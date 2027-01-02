# Naming conventions

These are recommended conventions for applications using `@riao/rest`. 

## Quick reference

| Type | Casing | Pluralization | Filename | Examples | Notes |
| --- | --- | --- | --- | --- | --- |
| Endpoint class | PascalCase | Depends on operation | `create.ts`, `list.ts` | `CreateUserEndpoint`, `ListUsersEndpoint` | Use `Verb + Resource + Endpoint`; pluralize bulk operations such as `List` and `Search`. |
| Router class | PascalCase | Usually plural | `router.ts` | `UsersRouter`, `BlogPostsRouter`, `MainRouter` | Use `Resource + Router`; a top-level router can be named `MainRouter`. |
| RestQuery class | PascalCase | Usually plural | `rest-query.ts` | `UsersRestQuery`, `BlogPostsRestQuery` | Use `Resource + RestQuery`; configure it on the router to share it across retrieval endpoints. |
| URL path | kebab-case | Usually plural | - | `/users`, `/blog-posts`, `/users/:id` | Use lowercase, leading `/`, and no trailing slash for resource paths; use `:id` for the built-in record parameter. |
| API fields (columns) | snake_case | As appropriate | - | `name`, `display_name`, `user_id`, `created_at` | API fields must match `RestQuery.mapColumns()` keys; use a mapped key rather than a raw database column name. |
| API index/barrel | lowercase | - | `index.ts` | `src/users/api/index.ts` |  |

## Example

### Endpoints

| Operation | Endpoint class | Filename | Default path | Method |
| --- | --- | --- | --- | --- |
| Create | `CreateUserEndpoint` | `src/users/api/create.ts` | `/` | `POST` |
| Get one | `GetUserEndpoint` | `src/users/api/get-one.ts` | `/:id` | `GET` |
| List | `ListUsersEndpoint` | `src/users/api/list.ts` | `/` | `GET` |
| Search | `SearchUsersEndpoint` | `src/users/api/search.ts` | `/search` | `POST` |
| Update | `UpdateUserEndpoint` | `src/users/api/update.ts` | `/:id` | `PATCH` |
| Delete | `DeleteUserEndpoint` | `src/users/api/delete.ts` | `/:id` | `DELETE` |

`src/users/api/create.ts`

```ts
import { RiaoCreateEndpoint } from '@riao/rest';
import type { User } from '../user';

export class CreateUserEndpoint extends RiaoCreateEndpoint<User> {
    ...
}
```

`src/users/api/get-one.ts`

```ts
import { RiaoGetOneEndpoint } from '@riao/rest';
import type { User } from '../user';

export class GetUserEndpoint extends RiaoGetOneEndpoint<User> {
    ...
}
```

`src/users/api/list.ts`

```ts
import { RiaoGetListEndpoint } from '@riao/rest';
import type { User } from '../user';

export class ListUsersEndpoint extends RiaoGetListEndpoint<User> {
    ...
}
```

`src/users/api/search.ts`

```ts
import { RiaoSearchEndpoint } from '@riao/rest';
import type { User } from '../user';

export class SearchUsersEndpoint extends RiaoSearchEndpoint<User> {
    ...
}
```

`src/users/api/update.ts`

```ts
import { RiaoUpdateEndpoint } from '@riao/rest';
import type { User } from '../user';

export class UpdateUserEndpoint extends RiaoUpdateEndpoint<User> {
    ...
}
```

`src/users/api/delete.ts`

```ts
import { RiaoDeleteEndpoint } from '@riao/rest';
import type { User } from '../user';

export class DeleteUserEndpoint extends RiaoDeleteEndpoint<User> {
    ...
}
```

### Routers

`src/users/api/router.ts`

```ts
import type { ApiRoute } from 'api-machine/router/base';
import { RiaoRouter } from '@riao/rest';
import { type User, userRepo } from '../';
import { UsersRestQuery } from './rest-query';
import { CreateUserEndpoint } from './create';
import { DeleteUserEndpoint } from './delete';
import { GetUserEndpoint } from './get-one';
import { ListUsersEndpoint } from './list';
import { SearchUsersEndpoint } from './search';
import { UpdateUserEndpoint } from './update';

export class UsersRouter extends RiaoRouter<User> {
  override repo = userRepo;
  override path = '/users';
  override restQuery = UsersRestQuery;

  protected override async routes(): Promise<ApiRoute[]> {
    return [
      CreateUserEndpoint,
      GetUserEndpoint,
      ListUsersEndpoint,
      SearchUsersEndpoint,
      UpdateUserEndpoint,
      DeleteUserEndpoint,
    ];
  }
}
```

### API index

`src/users/api/index.ts`

```ts
export * from './router';
```

If a parent router imports the feature's public entry point, use `import { UsersRouter } from './users/api';`.

## API and database names

Choose consistent names for public API fields and match your database schema, such as `created_at` and `user_id`.

If the two differ, map explicitly rather than relying on automatic conversion. For example, a shared retrieval query can expose `createdAt` while selecting `users.created_at`. See [RestQuery column mapping](../rest-query.md#column-mapping) for the mapping example and configuration.

## Related Documentation

- [README](../../README.md) - installation, quick start, and endpoint overview
- [RestQuery Guide](../rest-query.md) - shared retrieval configuration, column mapping, and joins
- [Search Endpoint Guide](../search-endpoint.md) - search fields and request examples
- [Quick-start example](../../examples/quick-start/index.ts) - endpoint and router usage in this repository
