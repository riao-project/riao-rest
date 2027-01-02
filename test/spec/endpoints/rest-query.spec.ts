import 'jasmine';
import {
	and,
	DatabaseQueryBuilder,
	gt,
	or,
	SelectQuery,
	Subquery,
} from '@riao/dbal';
// eslint-disable-next-line max-len
import type { KeyValExpression } from '@riao/dbal/expression/key-val-expression';
import { identifier } from '@riao/dbal/expression/identifier';
import { SqliteDriver } from '@riao/sqlite';
import { UnprocessableEntityError } from 'api-machine';
import {
	RiaoGetListEndpoint,
	RiaoGetOneEndpoint,
} from '../../../src/endpoints';
import { RiaoSearchEndpoint } from '../../../src/endpoints/search-endpoint';
import {
	DefaultRestQuery,
	RestQuery,
	RestQueryBuilder,
	RestSearchQueryBuilder,
} from '../../../src/query';
import { RiaoRouter } from '../../../src/router';
import { RiaoColumnMap } from '../../../src/query/column-map';
import { createTestEndpoint } from '../../helpers/create-test-endpoint';
import * as publicApi from '../../../src';

interface Record {
	id: string;
	name: string;
	secret: string;
}

class ResourceQuery extends RestQuery<Record> {
	override mapColumns() {
		return {
			id: { column: 'id' },
			name: { column: 'name' },
			secret: { column: 'secret' },
		};
	}
}

class ObjectMappingQuery extends RestQuery<Record> {
	override mapColumns(): RiaoColumnMap<Record> {
		return {
			id: { column: 'id' },
			display: { column: { column: 'name', as: 'publicName' } },
			expression: {
				column: { query: identifier('name'), as: 'computed' },
			},
		};
	}
}

class ResourceRouter extends RiaoRouter<Record> {
	override restQuery = ResourceQuery;

	protected override async routes() {
		return [];
	}
}

class ChildRouter extends RiaoRouter<Record> {
	protected override async routes() {
		return [];
	}
}

function searchQuery() {
	return new RestSearchQueryBuilder({ restQuery: new ResourceQuery() });
}

function columns(query: ReturnType<RestQueryBuilder<Record>['getQuery']>) {
	return query.columns?.map((column) =>
		typeof column === 'object' && 'as' in column ? column.as : column
	);
}

function conditions(
	query: ReturnType<RestQueryBuilder<Record>['getQuery']>
): unknown[] {
	return Array.isArray(query.where) ? query.where : [];
}

class JoinedQuery extends RestQuery<Record> {
	override mapColumns(): RiaoColumnMap<Record> {
		return {
			id: { column: 'id' },
			joined: {
				column: 'other.name',
				join: {
					table: 'other',
					alias: 'o',
					on: { 'o.id': identifier('id') },
				},
			},
			alsoJoined: {
				column: 'other.secret',
				join: [
					{
						table: 'other',
						alias: 'o',
						on: { 'o.id': identifier('id') },
					},
					{ table: 'third', on: { 'third.id': identifier('o.id') } },
				],
			},
		};
	}
}

describe('RestQuery configuration', () => {
	it('exports the query API from the package entry point', () => {
		expect(publicApi.RestQuery).toBe(RestQuery);
		expect(publicApi.DefaultRestQuery).toBe(DefaultRestQuery);
		expect(publicApi.RestQueryBuilder).toBe(RestQueryBuilder);
		expect(publicApi.RestSearchQueryBuilder).toBe(RestSearchQueryBuilder);
		expect(publicApi.RiaoQueryEndpoint).toBeDefined();
	});

	it('provides pagination defaults and no base conditions', async () => {
		const query = new ResourceQuery();
		expect(query.defaultQuery()).toEqual({
			limit: 1000,
			offset: 0,
		} as SelectQuery<Record>);
		await expectAsync(query.baseWhere()).toBeResolvedTo([]);
	});

	it('inherits router queries for all retrieval endpoints', () => {
		const parent = new ResourceRouter();
		parent.inject();
		const child = new ChildRouter();
		child.container.setParent(parent.container);
		child.inject();

		for (const Endpoint of [
			RiaoGetListEndpoint<Record>,
			RiaoGetOneEndpoint<Record>,
			RiaoSearchEndpoint<Record>,
		]) {
			const endpoint = new Endpoint();
			endpoint.container.setParent(child.container);
			endpoint.container.register('repo', null);
			endpoint.inject();
			expect(endpoint['restQueryInstance']).toBe(
				parent.restQueryInstance
			);
		}
	});

	it('lets endpoint-local queries override the parent query', () => {
		const parent = new ResourceRouter();
		parent.inject();
		class LocalQuery extends RestQuery<Record> {
			override mapColumns() {
				return { name: { column: 'name' } };
			}
		}
		class Endpoint extends RiaoSearchEndpoint<Record> {
			override restQuery = LocalQuery;
		}
		const endpoint = new Endpoint();
		endpoint.container.setParent(parent.container);
		endpoint.container.register('repo', null);
		endpoint.inject();

		expect(endpoint['restQueryInstance'] instanceof LocalQuery).toBeTrue();
	});

	it('selects only id when no query is configured', async () => {
		const endpoint = createTestEndpoint(RiaoGetListEndpoint<Record>);
		expect(
			endpoint['restQueryInstance'] instanceof DefaultRestQuery
		).toBeTrue();
		const builder = new RestSearchQueryBuilder({
			restQuery: endpoint['restQueryInstance'],
		});
		await builder.build({ order: { id: 'DESC' } });
		const query = builder.getQuery();
		expect(
			query.columns?.map((column) =>
				typeof column === 'object' && 'as' in column
					? column.as
					: column
			)
		).toEqual(['id']);
		expect(query.join).toBeUndefined();
		expect(query.orderBy).toEqual({ id: 'DESC' });
		expect(
			new DatabaseQueryBuilder()
				.select({
					table: 'records',
					...query,
				})
				.toDatabaseQuery().sql
		).toContain('SELECT "id" AS "id"');
	});

	it('validates order keys without sorting when absent', async () => {
		class JoinedQuery extends RestQuery<Record> {
			override mapColumns() {
				return {
					id: { column: 'id' },
					joined: {
						column: 'other.name',
						join: { table: 'other' },
					},
				};
			}
		}
		const builder = new RestSearchQueryBuilder({
			restQuery: new JoinedQuery(),
		});
		await builder.build({ order: { joined: undefined } });
		expect(builder.getQuery().orderBy).toBeUndefined();
		expect(builder.getQuery().join).toBeUndefined();
		await expectAsync(
			builder.build({ order: { secret: undefined } })
		).toBeRejectedWithError(
			'Column "secret" is not a valid selectable column.'
		);
	});

	it('rejects raw columns across all client query options', async () => {
		const endpoint = createTestEndpoint(RiaoSearchEndpoint<Record>);
		const restQuery = endpoint['restQueryInstance'];
		const message = 'Column "secret" is not a valid selectable column.';
		type BuildOptions = Parameters<
			RestSearchQueryBuilder<Record>['build']
		>[0];
		const build = async (options: BuildOptions) => {
			const builder = new RestSearchQueryBuilder({ restQuery });
			await builder.build(options);
		};
		await expectAsync(build({ columns: ['secret'] })).toBeRejectedWithError(
			message
		);
		await expectAsync(
			build({ order: { secret: 'DESC' } })
		).toBeRejectedWithError(message);

		type SearchOptions = Parameters<
			RestSearchQueryBuilder<Record>['buildSearch']
		>[0];
		const search = async (options: SearchOptions) => {
			const builder = new RestSearchQueryBuilder({ restQuery });
			await builder.build({});
			await builder.buildSearch(options);
		};
		await expectAsync(
			search({
				where: [{ column: 'secret', operator: '=', value: 'private' }],
				groupBy: undefined,
				aggregates: undefined,
			})
		).toBeRejectedWithError(message);
		await expectAsync(
			search({
				where: undefined,
				groupBy: ['secret'],
				aggregates: [{ column: 'id', function: 'count' }],
			})
		).toBeRejectedWithError(message);
		await expectAsync(
			search({
				where: undefined,
				groupBy: ['id'],
				aggregates: [{ column: 'secret', function: 'count' }],
			})
		).toBeRejectedWithError(message);
		await expectAsync(
			build({ columns: ['toString'] })
		).toBeRejectedWithError(
			'Column "toString" is not a valid selectable column.'
		);
	});

	it('resolves client keys in configured maps', async () => {
		class AliasedQuery extends RestQuery<Record> {
			override mapColumns() {
				return {
					publicName: { column: 'name' },
					id: { column: 'id' },
				};
			}
		}
		const builder = new RestSearchQueryBuilder({
			restQuery: new AliasedQuery(),
		});
		await builder.build({
			columns: ['publicName'],
			order: { publicName: 'DESC' },
		});
		await builder.buildSearch({
			where: [{ column: 'publicName', operator: '=', value: 'visible' }],
			groupBy: ['publicName'],
			aggregates: [
				{
					column: 'publicName',
					function: 'count',
					alias: 'n',
				},
			],
		});
		const query = builder.getQuery();
		expect(query.orderBy).toEqual({ name: 'DESC' });
		expect(query.groupBy).toEqual(['name']);
		const conditions: unknown[] = Array.isArray(query.where)
			? query.where
			: [];
		expect(conditions[0]).toEqual({ name: 'visible' });
		expect(query.columns?.[0]).toEqual({
			column: 'name',
			as: 'publicName',
		});
		await expectAsync(
			builder.build({ columns: ['name'] })
		).toBeRejectedWithError(
			'Column "name" is not a valid selectable column.'
		);
	});

	it('rejects an empty map instead of exposing all fields', async () => {
		class EmptyQuery extends RestQuery<Record> {
			override mapColumns() {
				return {};
			}
		}
		const builder = new RestSearchQueryBuilder({
			restQuery: new EmptyQuery(),
		});
		await builder.build({});
		expect(() => builder.getQuery()).toThrowError(
			'No selectable columns are configured for this query.'
		);
	});

	it('preserves configured columns and joins with an empty map', async () => {
		class ConfiguredQuery extends RestQuery<Record> {
			override mapColumns() {
				return {};
			}

			override defaultQuery() {
				return {
					columns: ['id' as const],
					join: [{ table: 'other' }],
					where: { id: 'base' },
				};
			}
		}
		const builder = new RestSearchQueryBuilder({
			restQuery: new ConfiguredQuery(),
		});
		await builder.build({});
		builder.appendCondition({ name: 'request' });
		const query = builder.getQuery();
		expect(query.columns).toEqual(['id']);
		expect(query.join?.map((join) => join.table)).toEqual(['other']);
		const conditions: unknown[] = Array.isArray(query.where)
			? query.where
			: [];
		expect(conditions.length).toBe(3);
		expect(conditions[0]).toEqual({ id: 'base' });
		expect(conditions[2]).toEqual({ name: 'request' });
	});

	it('does not add grouped fields to explicit columns', async () => {
		const builder = searchQuery();
		await builder.build({ columns: ['id'] });
		await builder.buildSearch({
			where: undefined,
			groupBy: ['name'],
			aggregates: [{ column: 'id', function: 'count', alias: 'total' }],
		});
		const query = builder.getQuery();
		expect(query.groupBy).toEqual(['name']);
		expect(
			query.columns?.map((column) =>
				typeof column === 'object' && 'as' in column
					? column.as
					: column
			)
		).toEqual(['id', 'total']);
	});

	it('defaults grouped projections to keys and aggregates', async () => {
		const builder = searchQuery();
		await builder.build({ columns: [] });
		await builder.buildSearch({
			where: undefined,
			groupBy: ['name'],
			aggregates: [{ column: 'id', function: 'count', alias: 'total' }],
		});
		const query = builder.getQuery();
		expect(
			query.columns?.map((column) =>
				typeof column === 'object' && 'as' in column
					? column.as
					: column
			)
		).toEqual(['name', 'total']);
	});

	it('ignores undefined optional order fields', async () => {
		const builder = searchQuery();
		const order = { name: 'DESC' as const };
		Reflect.set(order, 'id', undefined);
		await builder.build({ order });
		expect(builder.getQuery().orderBy).toEqual({ name: 'DESC' });
	});
});

describe('RestQueryBuilder', () => {
	it('selects non-join columns for empty projections', async () => {
		for (const selection of [undefined, []]) {
			const result = new RestQueryBuilder({
				restQuery: new JoinedQuery(),
			});
			await result.build({ columns: selection });
			expect(columns(result.getQuery())).toEqual(['id']);
			expect(result.getQuery().join).toBeUndefined();
		}
	});

	it('selects explicit columns in order without duplicates', async () => {
		const result = new RestQueryBuilder({ restQuery: new ResourceQuery() });
		await result.build({ columns: ['name', 'id', 'name'] });
		expect(columns(result.getQuery())).toEqual(['name', 'id']);
		expect(result.getQuery().columns?.[0]).toEqual({
			column: 'name',
			as: 'name',
		});
	});

	it('rejects unmapped and inherited object-property column names', () => {
		const result = new RestQueryBuilder({ restQuery: new ResourceQuery() });
		for (const key of ['missing', 'toString', 'constructor', '__proto__']) {
			expect(() => result.getMappedColumn(key)).toThrowError(
				`Column "${key}" is not a valid selectable column.`
			);
		}
	});

	it('does not select inherited column-map entries', async () => {
		class InheritedMapQuery extends RestQuery<Record> {
			override mapColumns(): RiaoColumnMap<Record> {
				const map = { id: { column: 'id' } };
				Object.setPrototypeOf(map, { inherited: { column: 'secret' } });
				return map;
			}
		}
		const result = new RestQueryBuilder({
			restQuery: new InheritedMapQuery(),
		});
		await result.build({});
		expect(columns(result.getQuery())).toEqual(['id']);
	});

	it('loads and deduplicates selected joins', async () => {
		const result = new RestQueryBuilder({ restQuery: new JoinedQuery() });
		await result.build({ columns: ['joined', 'alsoJoined'] });
		expect(columns(result.getQuery())).toEqual(['joined', 'alsoJoined']);
		expect(
			result.getQuery().join?.map((join) => join.alias || join.table)
		).toEqual(['o', 'third']);
	});

	it('loads order-only joins without selecting their fields', async () => {
		const result = new RestQueryBuilder({ restQuery: new JoinedQuery() });
		await result.build({ columns: ['id'], order: { joined: 'DESC' } });
		expect(columns(result.getQuery())).toEqual(['id']);
		expect(result.getQuery().join?.map((join) => join.alias)).toEqual([
			'o',
		]);
		expect<unknown>(result.getQuery().orderBy).toEqual({
			'other.name': 'DESC',
		});
	});

	it('preserves sort order and defaults null to ascending', async () => {
		const result = new RestQueryBuilder({ restQuery: new ResourceQuery() });
		const order = { name: 'DESC' as const, id: 'ASC' as const };
		Reflect.set(order, 'secret', null);
		await result.build({ order });
		expect(Object.keys(result.getQuery().orderBy || {})).toEqual([
			'name',
			'id',
			'secret',
		]);
		expect(result.getQuery().orderBy).toEqual({
			name: 'DESC',
			id: 'ASC',
			secret: 'ASC',
		});
	});

	it('honors pagination defaults and explicit zero offset', async () => {
		const result = new RestQueryBuilder({ restQuery: new ResourceQuery() });
		await result.build({});
		expect(result.getQuery().limit).toBe(1000);
		expect(result.getQuery().offset).toBe(0);
		await result.build({ limit: 12, offset: 0 });
		expect(result.getQuery().limit).toBe(12);
		expect(result.getQuery().offset).toBe(0);
	});

	it('isolates shared default containers across builders', async () => {
		const expression = new Subquery({ table: 'nested', columns: ['id'] });
		const defaults: SelectQuery<Record> = {
			limit: 1000,
			offset: 0,
			where: [expression],
			orderBy: { id: 'ASC' },
			groupBy: ['id'],
			columns: ['id'],
			join: [{ table: 'configured' }],
		};
		class SharedQuery extends ResourceQuery {
			override defaultQuery() {
				return defaults;
			}
		}
		const restQuery = new SharedQuery();
		const first = new RestSearchQueryBuilder({ restQuery });
		const second = new RestSearchQueryBuilder({ restQuery });

		await first.build({ limit: 5, offset: 2, order: { name: 'DESC' } });
		first.appendCondition({ name: 'first' });
		await first.buildSearch({
			where: undefined,
			groupBy: ['name'],
			aggregates: [{ column: 'id', function: 'count', alias: 'n' }],
		});
		const firstQuery = first.getQuery();

		await second.build({});
		const secondQuery = second.getQuery();
		expect(secondQuery).not.toBe(firstQuery);
		expect(secondQuery).not.toBe(defaults);
		expect<unknown>(secondQuery.where).not.toBe(defaults.where);
		expect<unknown>(secondQuery.where).not.toBe(firstQuery.where);
		expect(secondQuery.orderBy).not.toBe(defaults.orderBy);
		expect(secondQuery.groupBy).not.toBe(defaults.groupBy);
		expect(secondQuery.columns).not.toBe(defaults.columns);
		expect(secondQuery.join).not.toBe(defaults.join);
		const defaultGroup = conditions(secondQuery)[0];
		expect(Array.isArray(defaultGroup)).toBeTrue();
		expect(defaultGroup).toEqual([expression]);
		expect((defaultGroup as unknown[])[0]).toBe(expression);
		expect((defaultGroup as unknown[])[0] instanceof Subquery).toBeTrue();
		expect(secondQuery.limit).toBe(1000);
		expect(secondQuery.offset).toBe(0);
		expect(secondQuery.orderBy).toEqual({ id: 'ASC' });
		expect(secondQuery.groupBy).toEqual(['id']);
		expect(secondQuery.join?.map((join) => join.table)).toEqual([
			'configured',
		]);
		expect(firstQuery.limit).toBe(5);
		expect(firstQuery.offset).toBe(2);
		expect(firstQuery.orderBy).toEqual({ id: 'ASC', name: 'DESC' });
		expect(firstQuery.groupBy).toEqual(['id', 'name']);
		expect(defaults.limit).toBe(1000);
		expect(defaults.offset).toBe(0);
		expect<unknown>(defaults.where).toEqual([expression]);
		expect(defaults.orderBy).toEqual({ id: 'ASC' });
		expect(defaults.groupBy).toEqual(['id']);
		expect(defaults.columns).toEqual(['id']);
		expect(defaults.join?.map((join) => join.table)).toEqual([
			'configured',
		]);
	});

	it('merges joins with mapped definitions taking precedence', async () => {
		class ConfiguredJoinQuery extends JoinedQuery {
			override defaultQuery() {
				return {
					join: [
						{
							table: 'other',
							alias: 'o',
							on: { old: 'condition' },
						},
						{ table: 'configured' },
					],
				};
			}
		}
		const result = new RestQueryBuilder({
			restQuery: new ConfiguredJoinQuery(),
		});
		await result.build({ columns: ['joined'] });
		const joins = result.getQuery().join || [];
		expect(joins.map((join) => join.alias || join.table)).toEqual([
			'o',
			'configured',
		]);
		expect<unknown>(joins[0].on).toEqual({ 'o.id': identifier('id') });
		expect(result.getQuery().join).toEqual(joins);
	});

	it('keeps insertion order for numeric-looking join aliases', async () => {
		class NumericAliasQuery extends RestQuery<Record> {
			override mapColumns() {
				return {
					id: { column: 'id' },
					mapped: {
						column: 'mapped.id',
						join: { table: 'mapped', alias: '2' },
					},
				};
			}

			override defaultQuery() {
				return {
					join: [
						{ table: 'first', alias: '10' },
						{ table: 'second', alias: '2' },
					],
				};
			}
		}
		const result = new RestQueryBuilder({
			restQuery: new NumericAliasQuery(),
		});

		await result.build({ columns: ['id', 'mapped'] });

		expect(result.getQuery().join?.map((join) => join.alias)).toEqual([
			'10',
			'2',
		]);
		expect(result.getQuery().join?.map((join) => join.table)).toEqual([
			'first',
			'mapped',
		]);
	});

	it('keeps dependent joins ordered and appends new joins', async () => {
		const posts = {
			table: 'posts',
			type: 'LEFT' as const,
			on: { 'posts.user_id': identifier('users.id') },
		};
		const comments = {
			table: 'comments',
			type: 'LEFT' as const,
			on: { 'comments.post_id': identifier('posts.id') },
		};
		const replacement = { ...posts, type: 'INNER' as const };
		class OrderedQuery extends RestQuery<Record> {
			override mapColumns() {
				return {
					id: { column: 'users.id' },
					post: { column: 'posts.title', join: replacement },
					comment: {
						column: 'comments.content',
						join: [
							comments,
							{
								table: 'tags',
								on: { 'tags.id': identifier('comments.id') },
							},
						],
					},
				};
			}

			override defaultQuery() {
				return { join: [posts, comments] };
			}
		}
		const driver = new SqliteDriver();
		await driver.connect({
			database: ':memory:',
			host: '',
			port: 0,
			username: '',
			password: '',
		});

		try {
			await driver.query({
				sql: 'CREATE TABLE users (id TEXT);',
			});
			await driver.query({
				sql: 'CREATE TABLE posts (id TEXT, user_id TEXT, title TEXT);',
			});
			await driver.query({
				sql:
					'CREATE TABLE comments ' +
					'(id TEXT, post_id TEXT, content TEXT);',
			});
			await driver.query({ sql: 'CREATE TABLE tags (id TEXT);' });
			await driver.query({
				sql: 'INSERT INTO users VALUES (?);',
				params: ['1'],
			});
			await driver.query({
				sql: 'INSERT INTO posts VALUES (?, ?, ?);',
				params: ['2', '1', 'post'],
			});
			await driver.query({
				sql: 'INSERT INTO comments VALUES (?, ?, ?);',
				params: ['3', '2', 'comment'],
			});
			await driver.query({
				sql: 'INSERT INTO tags VALUES (?);',
				params: ['3'],
			});

			const result = new RestQueryBuilder({
				restQuery: new OrderedQuery(),
			});
			await result.build({ columns: ['id', 'post', 'comment'] });
			const query = result.getQuery();
			expect(query.join?.map((join) => join.table)).toEqual([
				'posts',
				'comments',
				'tags',
			]);
			expect<unknown>(query.join?.[0]).toBe(replacement);
			expect(result.getQuery().join?.map((join) => join.table)).toEqual([
				'posts',
				'comments',
				'tags',
			]);
			const sql = new DatabaseQueryBuilder()
				.select({
					table: 'users',
					...query,
				})
				.toDatabaseQuery();
			expect(sql.sql.indexOf('JOIN "posts"')).toBeLessThan(
				sql.sql.indexOf('JOIN "comments"')
			);
			expect(sql.sql.indexOf('JOIN "comments"')).toBeLessThan(
				sql.sql.indexOf('JOIN "tags"')
			);
			expect((await driver.query(sql)).results).toEqual([
				{ id: '1', post: 'post', comment: 'comment' },
			]);
		}
		finally {
			await driver.disconnect();
		}
	});

	it('combines base conditions and request conditions with AND', async () => {
		class BaseWhereQuery extends ResourceQuery {
			override async baseWhere(): Promise<KeyValExpression[]> {
				return [{ tenant: 'tenant' }, { active: true }];
			}
		}
		const result = new RestSearchQueryBuilder({
			restQuery: new BaseWhereQuery(),
		});
		await result.build({});
		await result.buildSearch({
			where: [{ column: 'name', operator: '=', value: 'visible' }],
			groupBy: undefined,
			aggregates: undefined,
		});
		expect(conditions(result.getQuery())).toEqual([
			{ tenant: 'tenant' },
			and,
			{ active: true },
			and,
			{ name: 'visible' },
		]);
	});

	it('groups default OR conditions before appended filters', async () => {
		const defaults: SelectQuery<Record> = {
			where: [{ id: '1' }, or, { id: '2' }],
		};
		class OrQuery extends ResourceQuery {
			override defaultQuery() {
				return defaults;
			}

			override async baseWhere(): Promise<KeyValExpression[]> {
				return [{ tenant: 'T' }];
			}
		}
		const result = new RestSearchQueryBuilder({ restQuery: new OrQuery() });

		await result.build({});
		result.appendCondition({ id: '1' });
		await result.buildSearch({
			where: [{ column: 'name', operator: '=', value: 'visible' }],
			groupBy: undefined,
			aggregates: undefined,
		});

		const query = result.getQuery();
		expect<unknown>(query.where).toEqual([
			[{ id: '1' }, or, { id: '2' }],
			and,
			{ tenant: 'T' },
			and,
			{ id: '1' },
			and,
			{ name: 'visible' },
		]);
		const sql = new DatabaseQueryBuilder()
			.select({
				table: 'records',
				...query,
			})
			.toDatabaseQuery().sql;
		expect(sql).toContain(
			'WHERE ((("id" = ?) OR ("id" = ?)) AND ("tenant" = ?) ' +
				'AND ("id" = ?) AND ("name" = ?))'
		);
		expect<unknown>(defaults.where).toEqual([{ id: '1' }, or, { id: '2' }]);
	});

	it('groups default expressions even without new filters', async () => {
		const defaults: SelectQuery<Record> = {
			where: [{ id: '1' }, or, { id: '2' }],
		};
		class OrQuery extends ResourceQuery {
			override defaultQuery() {
				return defaults;
			}
		}
		const result = new RestQueryBuilder({ restQuery: new OrQuery() });

		await result.build({});

		expect<unknown>(result.getQuery().where).toEqual([
			[{ id: '1' }, or, { id: '2' }],
		]);
		expect<unknown>(defaults.where).toEqual([{ id: '1' }, or, { id: '2' }]);
	});

	it('does not group an empty default array', async () => {
		class EmptyWhereQuery extends ResourceQuery {
			override defaultQuery() {
				return { where: [] };
			}
		}
		const result = new RestQueryBuilder({
			restQuery: new EmptyWhereQuery(),
		});

		await result.build({});
		expect<unknown>(result.getQuery().where).toEqual([]);
		result.appendCondition({ id: '1' });
		expect<unknown>(result.getQuery().where).toEqual([{ id: '1' }]);
	});

	it('waits for asynchronous base conditions before completing', async () => {
		class AsyncQuery extends ResourceQuery {
			override async baseWhere(): Promise<KeyValExpression[]> {
				await Promise.resolve();
				return [{ tenant: 'tenant' }];
			}
		}
		const result = new RestQueryBuilder({ restQuery: new AsyncQuery() });

		await result.build({});

		expect(conditions(result.getQuery())).toEqual([{ tenant: 'tenant' }]);
	});

	it('propagates asynchronous base-condition errors', async () => {
		class FailingQuery extends ResourceQuery {
			override async baseWhere(): Promise<KeyValExpression[]> {
				await Promise.resolve();
				throw new Error('Cannot resolve base conditions');
			}
		}
		const result = new RestQueryBuilder({ restQuery: new FailingQuery() });

		await expectAsync(result.build({})).toBeRejectedWithError(
			'Cannot resolve base conditions'
		);
	});
});

describe('RestSearchQueryBuilder', () => {
	it('supports comparisons without selecting filter columns', async () => {
		const result = searchQuery();
		await result.build({ columns: ['id'] });
		await result.buildSearch({
			where: [
				{ column: 'name', operator: '=', value: 'a' },
				{ column: 'name', operator: '<', value: 'b' },
				{ column: 'name', operator: '<=', value: 'c' },
				{ column: 'name', operator: '>', value: 'd' },
				{ column: 'name', operator: '>=', value: 'e' },
				{ column: 'name', operator: 'LIKE', value: '%f%' },
				{ column: 'name', operator: 'INARRAY', value: 'g, h' },
				{ column: 'name', operator: 'INARRAY', value: ['i', 'j'] },
				{
					column: 'name',
					operator: 'BETWEEN',
					value: null,
					minValue: 'k',
					maxValue: 'l',
				},
			],
			groupBy: undefined,
			aggregates: undefined,
		});
		const query = result.getQuery();
		const values = conditions(query);
		expect(values.length).toBe(17);
		expect(values.filter((value) => value === and).length).toBe(8);
		expect(values[0]).toEqual({ name: 'a' });
		expect(values[6]).toEqual({ name: gt('d') });
		expect(columns(query)).toEqual(['id']);
	});

	it('loads filter joins without selecting joined fields', async () => {
		const result = new RestSearchQueryBuilder({
			restQuery: new JoinedQuery(),
		});
		await result.build({ columns: ['id'] });
		await result.buildSearch({
			where: [{ column: 'joined', operator: '=', value: 'visible' }],
			groupBy: undefined,
			aggregates: undefined,
		});
		expect(columns(result.getQuery())).toEqual(['id']);
		expect(result.getQuery().join?.map((join) => join.alias)).toEqual([
			'o',
		]);
		expect(conditions(result.getQuery())[0]).toEqual({
			'other.name': 'visible',
		});
	});

	it('rejects missing BETWEEN bounds and non-string filters', async () => {
		const result = searchQuery();
		await result.build({});
		await expectAsync(
			result.buildSearch({
				where: [{ column: 'name', operator: 'BETWEEN', value: null }],
				groupBy: undefined,
				aggregates: undefined,
			})
		).toBeRejectedWithError(
			/BETWEEN operator requires both minValue and maxValue/
		);
		class ExpressionQuery extends RestQuery<Record> {
			override mapColumns() {
				return {
					id: { column: { query: identifier('id'), as: 'id' } },
				};
			}
		}
		const expression = new RestSearchQueryBuilder({
			restQuery: new ExpressionQuery(),
		});
		await expression.build({ columns: ['id'] });
		await expectAsync(
			expression.buildSearch({
				where: [{ column: 'id', operator: '=', value: 'x' }],
				groupBy: undefined,
				aggregates: undefined,
			})
		).toBeRejectedWithError(
			UnprocessableEntityError,
			'Column "id" is not supported for filtering.'
		);
	});

	it('rejects unsupported filters and aggregates', async () => {
		const filter = { column: 'name', operator: '=' as const, value: 'x' };
		Reflect.set(filter, 'operator', 'INVALID');
		const result = searchQuery();
		await result.build({});
		await expectAsync(
			result.buildSearch({
				where: [filter],
				groupBy: undefined,
				aggregates: undefined,
			})
		).toBeRejectedWithError(/Unsupported operator "INVALID"/);

		const aggregate = { column: 'id', function: 'count' as const };
		Reflect.set(aggregate, 'function', 'invalid');
		await expectAsync(
			result.buildSearch({
				where: undefined,
				groupBy: ['id'],
				aggregates: [aggregate],
			})
		).toBeRejectedWithError(
			/Aggregate function "invalid" is not supported/
		);
	});

	it('ignores empty grouping and aggregate arrays', async () => {
		for (const options of [
			{ groupBy: [], aggregates: undefined },
			{ groupBy: undefined, aggregates: [] },
			{ groupBy: [], aggregates: [] },
		]) {
			const result = searchQuery();
			await result.build({});
			await result.buildSearch({ where: undefined, ...options });
			expect(result.getQuery().groupBy).toBeUndefined();
			expect(columns(result.getQuery())).toEqual([
				'id',
				'name',
				'secret',
			]);
		}
	});

	it('requires companions for grouping and aggregation', async () => {
		const options = [
			{ groupBy: ['name'], aggregates: undefined },
			{ groupBy: ['name'], aggregates: [] },
			{
				groupBy: undefined,
				aggregates: [{ column: 'id', function: 'count' as const }],
			},
			{
				groupBy: [],
				aggregates: [{ column: 'id', function: 'count' as const }],
			},
		];
		for (const option of options) {
			const result = searchQuery();
			await result.build({});
			await expectAsync(
				result.buildSearch({ where: undefined, ...option })
			).toBeRejectedWithError(
				/At least one (aggregate|groupBy column) is required/
			);
		}
	});

	it('supports aggregates with distinct aliases on one column', async () => {
		const result = searchQuery();
		await result.build({ columns: ['id'] });
		await result.buildSearch({
			where: undefined,
			groupBy: ['id'],
			aggregates: [
				{ column: 'id', function: 'count', alias: 'count' },
				{ column: 'id', function: 'sum', alias: 'sum' },
				{ column: 'id', function: 'avg', alias: 'avg' },
				{ column: 'id', function: 'min', alias: 'min' },
				{ column: 'id', function: 'max', alias: 'max' },
			],
		});
		expect(columns(result.getQuery())).toEqual([
			'id',
			'count',
			'sum',
			'avg',
			'min',
			'max',
		]);
		const sql = new DatabaseQueryBuilder()
			.select({
				table: 'records',
				...result.getQuery(),
			})
			.toDatabaseQuery().sql;
		for (const fn of ['COUNT', 'SUM', 'AVG', 'MIN', 'MAX']) {
			expect(sql).toContain(fn);
		}
	});

	it('rejects object-backed sort mappings with 422', async () => {
		for (const column of ['display', 'expression']) {
			const result = new RestSearchQueryBuilder({
				restQuery: new ObjectMappingQuery(),
			});
			await expectAsync(
				result.build({
					columns: ['id'],
					order: { [column]: 'ASC' },
				})
			).toBeRejectedWithError(
				UnprocessableEntityError,
				`Column "${column}" is not supported for sorting.`
			);
		}
	});

	it('rejects unsupported mappings before selecting them', async () => {
		const result = new RestSearchQueryBuilder({
			restQuery: new ObjectMappingQuery(),
		});
		await result.build({ columns: ['id'] });

		expect(() =>
			result.loadColumn({
				column: 'display',
				select: true,
				requireStringOperation: true,
			})
		).toThrowError(
			UnprocessableEntityError,
			'Column "display" is not supported for this operation.'
		);
		expect(columns(result.getQuery())).toEqual(['id']);
	});

	it('rejects object-backed group mappings with 422', async () => {
		for (const column of ['display', 'expression']) {
			const result = new RestSearchQueryBuilder({
				restQuery: new ObjectMappingQuery(),
			});
			await result.build({ columns: ['id'] });
			await expectAsync(
				result.buildSearch({
					where: undefined,
					groupBy: [column],
					aggregates: [{ column: 'id', function: 'count' }],
				})
			).toBeRejectedWithError(
				UnprocessableEntityError,
				`Column "${column}" is not supported for grouping.`
			);
		}
	});

	it('rejects object-backed non-count aggregates with 422', async () => {
		for (const column of ['display', 'expression']) {
			for (const fn of ['sum', 'avg', 'min', 'max'] as const) {
				const result = new RestSearchQueryBuilder({
					restQuery: new ObjectMappingQuery(),
				});
				await result.build({ columns: ['id'] });
				await expectAsync(
					result.buildSearch({
						where: undefined,
						groupBy: ['id'],
						aggregates: [{ column, function: fn }],
					})
				).toBeRejectedWithError(
					UnprocessableEntityError,
					`Column "${column}" is not supported ` +
						'for non-count aggregation.'
				);
			}
		}
	});

	it('still selects object mappings and accepts them for count', async () => {
		const result = new RestSearchQueryBuilder({
			restQuery: new ObjectMappingQuery(),
		});
		await result.build({ columns: ['id', 'display', 'expression'] });
		await result.buildSearch({
			where: undefined,
			groupBy: ['id'],
			aggregates: [{ column: 'display', function: 'count', alias: 'n' }],
		});
		const query = result.getQuery();
		expect(columns(query)).toEqual(['id', 'display', 'expression', 'n']);
		const sql = new DatabaseQueryBuilder()
			.select({
				table: 'records',
				...query,
			})
			.toDatabaseQuery().sql;
		expect(sql).toContain('COUNT(*) AS "n"');
		expect(sql).toContain('"name" AS "display"');
	});

	it('rejects duplicate aggregate aliases', async () => {
		const result = searchQuery();
		await result.build({});
		await expectAsync(
			result.buildSearch({
				where: undefined,
				groupBy: ['id'],
				aggregates: [
					{ column: 'id', function: 'count', alias: 'same' },
					{ column: 'id', function: 'sum', alias: 'same' },
				],
			})
		).toBeRejectedWithError('Duplicate aggregate alias or column "same".');
	});

	it('keeps separate builder instances isolated', async () => {
		const restQuery = new ResourceQuery();
		const first = new RestSearchQueryBuilder({ restQuery });
		await first.build({ columns: ['name'], limit: 3 });
		await first.buildSearch({
			where: [{ column: 'name', operator: '=', value: 'first' }],
			groupBy: undefined,
			aggregates: undefined,
		});
		const second = new RestSearchQueryBuilder({ restQuery });
		await second.build({});
		expect(columns(second.getQuery())).toEqual(['id', 'name', 'secret']);
		expect(second.getQuery().limit).toBe(1000);
		expect(second.getQuery().where).toBeUndefined();
	});
});
