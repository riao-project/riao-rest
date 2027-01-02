# @riao/rest

Build production-ready REST APIs in minutes with pre-configured CRUD endpoints and intelligent routing.

## Features

- **Ready-to-use CRUD endpoints** - Create, read, update, and delete operations out of the box
- **Type-safe** - Full TypeScript support with generic types
- **Database agnostic** - Works with any database through [@riao/dbal](https://github.com/riao-project/riao-dbal)
- **Built-in validation** - Integrate [valsan](https://github.com/riao-project/valsan) validators seamlessly
- **Self-documenting** - Automatically servers Swagger/OpenAPI docs from your code
- **Flexible & extensible** - Override any behavior to match your requirements
- **Error handling** - Standard REST error responses included
- **Secure** - Configure column allow-lists, maps, joins, and base conditions for GetList, GetOne, and Search endpoints

## Installation

```bash
npm install @riao/rest api-machine valsan
```

## Requirements

- Node.js 22+
- npm 10.8.2+
- [@riao/dbal](https://github.com/riao-project/riao-dbal)

## Quick Start

`src/users.ts`
```typescript
import { RestServer } from 'api-machine';
import {
    RiaoRouter,
    RiaoCreateEndpoint,
    RiaoGetListEndpoint, 
    RiaoGetOneEndpoint,
    RiaoSearchEndpoint,
    RiaoUpdateEndpoint,
    RiaoDeleteEndpoint,
    RestQuery
} from '@riao/rest';
import {
    ComposedValSan,
    EmailValidator,
    LengthValidator,
    ObjectValSan,
    TrimSanitizer
} from 'valsan';

import { maindb } from '../database/main';

// Define your model
interface User {
  id: string;
  name: string;
  email: string;
}

const userRepo = maindb.getQueryRepository<User>({
    table: 'users',
});

const userValidators = {
    id: new ComposedValSan([
        new LengthValidator({ min: 1, max: 36 })
    ]),
    name: new ComposedValSan([
	    new TrimSanitizer(),
	    new LengthValidator({ minLength: 1, maxLength: 100 }),
    ]),
    email: new ComposedValSan([
        new TrimSanitizer(),
        new LengthValidator({ minLength: 10, maxLength: 100 }),
        new EmailValidator(),
    ])
};

class UsersRestQuery extends RestQuery<User> {
  override mapColumns() {
    return {
      id: { column: 'users.id' },
      name: { column: 'users.name' },
      email: { column: 'users.email' },
    };
  }

  override async baseWhere() {
    return { deactivted_at: null };
  }
}

// Create endpoints by extending base classes
class CreateUserEndpoint extends RiaoCreateEndpoint<User> {
  override body = new ObjectValSan({
    schema: {
      name: userValidators.name,
      email: userValidators.email,
    }
  });

  override response = new ObjectValSan({
    schema: {
      id: userValidators.id
    }
  });
}

class ListUsersEndpoint extends RiaoGetListEndpoint<User> {}
class SearchUsersEndpoint extends RiaoSearchEndpoint<User> {}

class GetUserEndpoint extends RiaoGetOneEndpoint<User> {
  override params = new ObjectValSan({
    schema: {
      id: userValidators.id
    }
  });
}

class UpdateUserEndpoint extends RiaoUpdateEndpoint<User> {
  override params = new ObjectValSan({
    schema: {
      id: userValidators.id
    }
  });

  override body = new ObjectValSan({
    schema: {
      name: userValidators.name.copy({ isOptional: true }),
      email: userValidators.email.copy({ isOptional: true })
    }
  });
}

class DeleteUserEndpoint extends RiaoDeleteEndpoint<User> {
  override params = new ObjectValSan({
    schema: {
      id: userValidators.id
    }
  });
}

// Set up the router
class UsersRouter extends RiaoRouter<User> {
  override repo = userRepo;
  override path = '/users';
  override restQuery = UsersRestQuery;

  protected override async routes() {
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

// Start the server
class Server extends RestServer {
  override router = UsersRouter;
}
```

This creates a fully functional REST API with the following endpoints:

- `POST /users` - Create a user
- `GET /users` - List all users
- `GET /users/:id` - Get a specific user
- `POST /users/search` - Search users
- `PATCH /users/:id` - Update a user
- `DELETE /users/:id` - Delete a user

## Available Endpoints

### RiaoCreateEndpoint

Creates new records with automatic validation and conflict checking.

```typescript
class CreateEndpoint extends RiaoCreateEndpoint<YourModel> {
  override body = new ObjectValSan({ schema: { /* validators */ }});
  
  // Optional: Check for conflicts before creating
  override async checkConflict(request: ApiRequest): Promise<void> {
    // Your conflict logic
  }
}
```

### RiaoGetListEndpoint

Retrieves records from the database with pagination & sorting. It uses the router's `RestQuery` column map for default selection and `orderBy`.

```typescript
class ListEndpoint extends RiaoGetListEndpoint<YourModel> {}
```

### RiaoSearchEndpoint

Powerful search and filtering with support for complex queries, aggregations, and advanced filtering operators.

The search endpoint supports:
- **Advanced filtering** with multiple operators (equality, comparison, LIKE, INARRAY, BETWEEN)
- **Aggregations** (COUNT, SUM, AVG, MIN, MAX) with grouping
- **Flexible column selection** with security through column mapping
- **Sorting and pagination** for large result sets

For search request parameters and examples, see the [Search Endpoint Guide](docs/search-endpoint.md). For shared configuration, see the [RestQuery Guide](docs/rest-query.md).

```typescript
class SearchEndpoint extends RiaoSearchEndpoint<YourModel> {
  override responseExample = {
    records: [
      {
        id: 1,
        name: 'Example',
        email: 'example@example.com'
      }
    ],
    count: 148,
  };

  override response = new ObjectValSan({
    schema: {
      records: new ArrayValSan({
        schema: new ObjectValSan({ schema: userValidators }),
      }),
      count: new ComposedValSan([
        new StringToNumberValSan()
      ]),
    },
  });
}
```

Configure `restQuery` on the router, as in the Quick Start, or on an individual endpoint to override it. Search accepts client-provided `columns`, `where`, `groupBy`, `order`, and aggregate columns.

### RiaoGetOneEndpoint

Retrieves a single record by ID with automatic 404 handling. It uses the same router `RestQuery` for its default projection and base conditions.

```typescript
class GetEndpoint extends RiaoGetOneEndpoint<YourModel> {
  override params = new ObjectValSan({ schema: { /* validators */ }});
}
```

### RiaoUpdateEndpoint

Updates existing records with partial data support.

```typescript
class UpdateEndpoint extends RiaoUpdateEndpoint<YourModel> {
  override params = new ObjectValSan({ schema: { /* validators */ }});
  override body = new ObjectValSan({ schema: { /* validators */ }});
}
```

### RiaoDeleteEndpoint

Deletes records by ID.

```typescript
class DeleteEndpoint extends RiaoDeleteEndpoint<YourModel> {
  override params = new ObjectValSan({ schema: { /* validators */ }});
}
```

## RiaoRouter

The router manages your endpoints and injects the database repository. It can also provide a shared retrieval query to its retrieval endpoints and nested routers.

```typescript
class YourRouter extends RiaoRouter<YourModel> {
  override repo = yourRepository;
  override path = '/your-path';
  override restQuery = YourRestQuery;

  protected override async routes() {
    return [
      /* Your endpoint classes */
    ];
  }
}
```

## RestQuery

`RestQuery` defines the public allow-list shared by GetList, GetOne, and Search; without configuration, only `id` is exposed. Configure it on a router, or override it on an individual endpoint.

See the [RestQuery Guide](docs/rest-query.md) for configuration, mapping, joins, defaults, and endpoint behavior. For breaking changes, see the [Migration Guide](MIGRATION.md).

## Customization

Every endpoint can be customized by overriding methods:

```typescript
class CustomCreateEndpoint extends RiaoCreateEndpoint<User> {
  // Custom path
  override path = '/custom-path';
  
  // Custom status code
  override statusCode = 201;
  
  // Custom description for API docs
  override description = 'Create a new user';
  
  // Add custom error types
  override getErrors() {
    return {
      ...super.getErrors(),
      conflict: new ConflictError('User already exists'),
    };
  }
  
  // Override the main handler
  override async handle(request, response, next) {
    // Your custom logic
  }
}
```

## Documentation

- [RestQuery Guide](docs/rest-query.md) - shared retrieval configuration
- [Search Endpoint Guide](docs/search-endpoint.md) - search request parameters and examples
- [Migration Guide](MIGRATION.md) - breaking changes and migration steps
- [Naming conventions](docs/guides/naming-conventions.md) - recommended names for consumer applications

## Contributing & Development

See [contributing.md](docs/contributing/contributing.md) for information on how to develop or contribute to this project!
