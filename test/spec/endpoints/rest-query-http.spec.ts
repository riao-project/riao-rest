import 'jasmine';
import { ColumnType, like, or, QueryRepository, SelectQuery } from '@riao/dbal';
import { BigIntKeyColumn } from '@riao/dbal/column-pack';
import { RestServer } from 'api-machine';
import { maindb } from '../../../database/main';
import {
	RiaoGetListEndpoint,
	RiaoGetOneEndpoint,
	RiaoSearchEndpoint,
} from '../../../src/endpoints';
import { RestQuery } from '../../../src/query';
import { RiaoRouter } from '../../../src/router';

interface FixtureRecord {
	id: string;
	name: string;
	secret: string;
}

let fixtureRepo: QueryRepository<FixtureRecord>;
const fixtureDefaults: SelectQuery<FixtureRecord> = {
	limit: 1000,
	offset: 0,
	where: [{ id: '103' }, or, { name: like('visible%') }],
};

class FixtureQuery extends RestQuery<FixtureRecord> {
	override mapColumns() {
		return {
			id: { column: 'id' },
			publicName: { column: 'name' },
		};
	}

	override defaultQuery() {
		return fixtureDefaults;
	}

	override async baseWhere() {
		return [{ name: like('visible%') }];
	}
}

class ObjectMappingQuery extends FixtureQuery {
	override mapColumns() {
		return {
			...super.mapColumns(),
			display: { column: { column: 'name', as: 'publicName' } },
		};
	}
}

class ObjectListEndpoint extends RiaoGetListEndpoint<FixtureRecord> {
	override path = '/object-list';
	override restQuery = ObjectMappingQuery;
}

class ObjectSearchEndpoint extends RiaoSearchEndpoint<FixtureRecord> {
	override path = '/object-search';
	override restQuery = ObjectMappingQuery;
}

class FixtureRouter extends RiaoRouter<FixtureRecord> {
	override path = '/records';
	override repo = fixtureRepo;
	override restQuery = FixtureQuery;

	protected override async routes() {
		return [
			RiaoGetListEndpoint<FixtureRecord>,
			ObjectListEndpoint,
			RiaoGetOneEndpoint<FixtureRecord>,
			RiaoSearchEndpoint<FixtureRecord>,
			ObjectSearchEndpoint,
		];
	}
}

class FixtureServer extends RestServer {
	override router = FixtureRouter;

	getUrl() {
		const address = this.listener.address();

		if (!address || typeof address === 'string') {
			throw new Error('Fixture server did not bind a TCP port.');
		}

		return `http://127.0.0.1:${address.port}/records`;
	}
}

describe('Router-level RestQuery over HTTP', () => {
	const server = new FixtureServer({ port: 0 });
	let url: string;

	beforeAll(async () => {
		await maindb.ddl.createTable({
			name: 'rest_query_fixture',
			columns: [
				BigIntKeyColumn,
				{ name: 'name', type: ColumnType.TEXT },
				{ name: 'secret', type: ColumnType.TEXT },
			],
		});

		fixtureRepo = maindb.getQueryRepository<FixtureRecord>({
			table: 'rest_query_fixture',
			identifiedBy: 'id',
		});

		await fixtureRepo.insert({
			records: [
				{ id: '101', name: 'visible one', secret: 'private-one' },
				{ id: '102', name: 'visible two', secret: 'private-two' },
				{ id: '103', name: 'hidden', secret: 'private-hidden' },
			],
		});

		await server.start();
		url = server.getUrl();
	});

	afterAll(async () => {
		await server.stop();
		await maindb.ddl.dropTable({
			tables: 'rest_query_fixture',
			ifExists: true,
		});
	});

	it('the database contains the field excluded by the router', async () => {
		const stored = await fixtureRepo.findOne({ where: { id: '101' } });

		expect(stored?.secret).toBe('private-one');
	});

	it('GetList exposes mapped columns and applies base filters', async () => {
		const response = await fetch(
			`${url}?orderBy=publicName&orderDirection=ASC`
		);

		expect(response.status).toBe(200);

		const records = (await response.json()) as Record<string, unknown>[];
		expect(records).toEqual([
			{ id: 101, publicName: 'visible one' },
			{ id: 102, publicName: 'visible two' },
		]);
		expect(
			records.every((record) => !Object.hasOwn(record, 'secret'))
		).toBeTrue();
	});

	it('GetList rejects raw database columns even if they exist', async () => {
		for (const column of ['secret', 'name']) {
			for (const direction of ['', '&orderDirection=ASC']) {
				const response = await fetch(
					`${url}?orderBy=${column}${direction}`
				);

				expect(response.status).toBe(422);

				const body = (await response.json()) as { message: string };
				expect(body.message).toBe(
					`Column "${column}" is not a valid selectable column.`
				);
			}
		}
	});

	it('GetOne exposes mapped columns and hides filtered records', async () => {
		const response = await fetch(`${url}/101`);

		expect(response.status).toBe(200);

		const record = (await response.json()) as Record<string, unknown>;
		expect(record).toEqual({ id: 101, publicName: 'visible one' });
		expect(Object.hasOwn(record, 'secret')).toBeFalse();

		const hidden = await fetch(`${url}/103`);

		expect(hidden.status).toBe(404);
	});

	it('GetOne and GetList limits do not alter later requests', async () => {
		const one = await fetch(`${url}/101`);
		expect(one.status).toBe(200);

		const afterOne = await fetch(url);
		expect(afterOne.status).toBe(200);
		expect(((await afterOne.json()) as unknown[]).length).toBe(2);

		const limited = await fetch(
			`${url}?limit=1&orderBy=publicName&orderDirection=DESC`
		);
		expect(limited.status).toBe(200);
		expect(((await limited.json()) as unknown[]).length).toBe(1);

		const afterLimit = await fetch(url);
		expect(afterLimit.status).toBe(200);
		expect(((await afterLimit.json()) as unknown[]).length).toBe(2);
		expect(fixtureDefaults.limit).toBe(1000);
		expect<unknown>(fixtureDefaults.where).toEqual([
			{ id: '103' },
			or,
			{ name: like('visible%') },
		]);
		expect(fixtureDefaults.orderBy).toBeUndefined();
	});

	it('GetOne and Search cannot bypass default OR filters', async () => {
		const hidden = await fetch(`${url}/103`);
		expect(hidden.status).toBe(404);

		const visible = await fetch(`${url}/101`);
		expect(visible.status).toBe(200);

		const response = await fetch(`${url}/search`, {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({
				where: [{ column: 'id', operator: '=', value: '103' }],
			}),
		});
		expect(response.status).toBe(200);
		const body = (await response.json()) as {
			records: unknown[];
			count: number;
		};
		expect(body).toEqual({ records: [], count: 0 });
	});

	it('Search resolves mapped keys and hides the unmapped field', async () => {
		const response = await fetch(`${url}/search`, {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({
				columns: ['id', 'publicName'],
				where: [
					{
						column: 'publicName',
						operator: '=',
						value: 'visible one',
					},
				],
				order: { publicName: 'ASC' },
			}),
		});

		expect(response.status).toBe(200);

		const body = (await response.json()) as {
			records: Record<string, unknown>[];
			count: number;
		};
		expect(body).toEqual({
			records: [{ id: 101, publicName: 'visible one' }],
			count: 1,
		});
		expect(Object.hasOwn(body.records[0], 'secret')).toBeFalse();
	});

	it('Search rejects raw columns in every client query option', async () => {
		for (const column of ['secret', 'name']) {
			const requests = [
				{ columns: [column] },
				{ where: [{ column, operator: '=', value: 'visible one' }] },
				{
					groupBy: [column],
					aggregates: [{ column: 'id', function: 'count' }],
				},
				{ order: { [column]: 'ASC' } },
				{
					groupBy: ['id'],
					aggregates: [{ column, function: 'count' }],
				},
			];

			for (const body of requests) {
				const response = await fetch(`${url}/search`, {
					method: 'POST',
					headers: { 'Content-Type': 'application/json' },
					body: JSON.stringify(body),
				});

				expect(response.status)
					.withContext(JSON.stringify(body))
					.toBe(422);
			}
		}
	});

	it('returns 422 for unsupported object-backed operations', async () => {
		const list = await fetch(
			`${url}/object-list?orderBy=display&orderDirection=ASC`
		);
		expect(list.status).toBe(422);
		expect((await list.json() as { message: string }).message).toBe(
			'Column "display" is not supported for sorting.'
		);

		const requests = [
			{
				body: { columns: ['id'], order: { display: 'ASC' } },
				operation: 'sorting',
			},
			{
				body: {
					columns: ['id'],
					groupBy: ['display'],
					aggregates: [{ column: 'id', function: 'count' }],
				},
				operation: 'grouping',
			},
			{
				body: {
					columns: ['id'],
					groupBy: ['id'],
					aggregates: [{ column: 'display', function: 'sum' }],
				},
				operation: 'non-count aggregation',
			},
			{
				body: {
					columns: ['id'],
					where: [{ column: 'display', operator: '=', value: 'x' }],
				},
				operation: 'filtering',
			},
		];

		for (const { body, operation } of requests) {
			const response = await fetch(`${url}/object-search`, {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify(body),
			});
			expect(response.status).withContext(JSON.stringify(body)).toBe(422);
			expect((await response.json() as { message: string }).message).toBe(
				`Column "display" is not supported for ${operation}.`
			);
		}

		const count = await fetch(`${url}/object-search`, {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({
				columns: ['id'],
				groupBy: ['id'],
				aggregates: [
					{
						column: 'display',
						function: 'count',
						alias: 'n',
					},
				],
			}),
		});
		expect(count.status).toBe(200);
	});

	it('Search applies base conditions to records and count', async () => {
		const response = await fetch(`${url}/search`, {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({}),
		});

		expect(response.status).toBe(200);

		const body = (await response.json()) as {
			records: Record<string, unknown>[];
			count: number;
		};
		expect(body.count).toBe(2);
		expect(body.records.length).toBe(2);
		expect(
			body.records.some((record) => String(record['id']) === '103')
		).toBeFalse();
	});
});
