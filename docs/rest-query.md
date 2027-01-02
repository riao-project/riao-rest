# RestQuery Guide

`RestQuery` defines shared retrieval behavior for `RiaoGetListEndpoint`, `RiaoGetOneEndpoint`, and `RiaoSearchEndpoint`. Configure it on a router to share column exposure, joins, defaults, and base conditions across endpoints.

## Table of Contents

- [Setup and inheritance](#setup-and-inheritance)
- [Column mapping](#column-mapping)
- [Joins](#joins)
- [Defaults and base conditions](#defaults-and-base-conditions)
- [Retrieval endpoint behavior](#retrieval-endpoint-behavior)
- [Migration Guide](../MIGRATION.md)

## Setup and inheritance

```typescript
import {
	RestQuery,
	RiaoGetListEndpoint,
	RiaoGetOneEndpoint,
	RiaoRouter,
	RiaoSearchEndpoint,
} from '@riao/rest';

class UsersRestQuery extends RestQuery<User> {
	override mapColumns() {
		return {
			id: { column: 'users.id' },
			name: { column: 'users.name' },
			email: { column: 'users.email' },
			createdAt: { column: 'users.created_at' },
		};
	}
}

class UsersRouter extends RiaoRouter<User> {
	override repo = userRepo;
	override path = '/users';
	override restQuery = UsersRestQuery;

	protected override async routes() {
		return [
			RiaoGetListEndpoint<User>,
			RiaoGetOneEndpoint<User>,
			RiaoSearchEndpoint<User>,
		];
	}
}
```

- A router's query is inherited by nested routers and their retrieval endpoints.
- An endpoint may set `restQuery` itself. This **replaces** the parent router's restQuery; it does not automatically merge its map or base conditions.
- To retain a parent query's behavior, extend the parent class and call `super.mapColumns()` or `await super.baseWhere()` explicitly.
- The default `DefaultRestQuery` maps only the `id` column. An explicitly
  empty custom map is an error unless default columns are configured.

## Column mapping

`mapColumns()` returns a column-map keyed by public API names. Client-supplied names in Search's `columns`, `where`, `groupBy`, `order`, and aggregates, and GetList's `orderBy`, must be keys in this map. Raw database names are rejected unless they are also mapped keys. Use qualified names in the map when joins could make a column ambiguous (e.g. `users.name` rather than `name`).

```typescript
class UsersRestQuery extends RestQuery<User> {
	override mapColumns() {
		return {
			id: { column: 'users.id' },
			name: { column: 'users.name' },
			email: { column: 'users.email' },
			createdAt: { column: 'users.created_at' },
		};
	}
}
```

The key is the returned API field name; the value points to a physical column or a selection expression and can include a join. Fields that require joins are not selected by default. Search can select them explicitly, and filters or sorting can load their joins without implicitly selecting them.

For filtering, sorting, grouping, and non-count aggregates, mappings must be string column names. Object-backed mappings can still be selected explicitly and used with `count`; other operations return 422 for those mappings.

## Joins

Use an identifier expression for `on`; a raw string is treated as a bound value, not as SQL. Multiple joins can be supplied as an array. They are processed in array order and deduplicated by alias or table name; use distinct aliases when joining the same table for different purposes.

```typescript
import { identifier } from '@riao/dbal/expression/identifier';

class OrdersRestQuery extends RestQuery<Order> {
	override mapColumns() {
		return {
			id: { column: 'orders.id' },
			status: { column: 'orders.status' },
			total: { column: 'orders.total' },
			customer_name: {
				column: 'customers.name',
				join: {
					table: 'customers',
					type: 'INNER',
					on: {
						'orders.customer_id': identifier('customers.id'),
					},
				},
			},
		};
	}
}
```

For multi-table paths, supply each join in order and select from the alias when the same table is joined more than once:

```typescript
class CommentsRestQuery extends RestQuery<Comment> {
	override mapColumns() {
		return {
			id: { column: 'comments.id' },
			content: { column: 'comments.content' },
			postAuthorEmail: {
				column: 'post_authors.email',
				join: [
					{
						table: 'posts',
						alias: 'posts',
						type: 'INNER',
						on: { 'comments.post_id': identifier('posts.id') },
					},
					{
						table: 'users',
						alias: 'post_authors',
						type: 'INNER',
						on: { 'posts.user_id': identifier('post_authors.id') },
					},
				],
			},
			commentAuthorEmail: {
				column: 'comment_authors.email',
				join: {
					table: 'users',
					alias: 'comment_authors',
					type: 'INNER',
					on: { 'comments.user_id': identifier('comment_authors.id') },
				},
			},
		};
	}
}
```

The [Search Endpoint Guide](search-endpoint.md) shows how to explicitly request joined fields and filter by their mapped keys.

## Defaults and base conditions

`defaultQuery()` is synchronous and can provide defaults such as `limit`, `offset`, or joins. The built-in defaults are `limit: 1000` and `offset: 0`.

```typescript
class UsersRestQuery extends RestQuery<User> {
	override mapColumns() {
		return {
			id: { column: 'users.id' },
			name: { column: 'users.name' },
		};
	}

	override defaultQuery() {
		return { ...super.defaultQuery(), limit: 50 };
	}

	override async baseWhere() {
		return [{ active: true }];
	}
}
```

`baseWhere()` is async and receives no request argument. It can return static conditions or await independent lookups, but does not itself provide request or tenant-specific context. An empty array adds no restriction. Conditions are ANDed with client filters and GetOne's ID condition, and Search uses them for both records and count. Do not include a condition in the map merely to filter on it; backend conditions need not be public fields.

## Retrieval endpoint behavior

| Endpoint | Behavior |
| --- | --- |
| GetList | Uses the default mapped projection, pagination, and `orderBy` by mapped key. It does not accept client-provided `columns`. |
| GetOne | Uses the default mapped projection and base conditions, then looks up the database field `id`. It does not accept client-provided `columns`. |
| Search | Uses the shared map for explicit `columns`, filters, ordering, grouping, and aggregates; base conditions also apply to the count. |

The default projection includes mapped columns without joins. An explicitly selected joined field is only available through Search. See [Search grouping and projections](search-endpoint.md#group-by-parameter) for grouped selection rules.
