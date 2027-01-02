# Search Endpoint Guide

The `RiaoSearchEndpoint` provides powerful query capabilities for searching, filtering, and aggregating data. It supports column selection, conditional filtering, aggregations, and sorting. Retrieval configuration is covered in the [RestQuery Guide](rest-query.md).

## Table of Contents

- [Basic Setup](#basic-setup)
- [Request Body](#request-body)
- [Columns Parameter](#columns-parameter)
- [Where Parameter](#where-parameter)
- [Aggregates Parameter](#aggregates-parameter)
- [Group By Parameter](#group-by-parameter)
- [Ordering Parameter](#ordering-parameter)
- [Pagination](#pagination)
- [Joined-field example](#joined-field-example)
- [Response Format](#response-format)
- [Complete Examples](#complete-examples)

## Basic Setup

Extend `RiaoSearchEndpoint` and register it on a router. Configure a shared `RestQuery` on the router to expose fields; without configuration, only `id` is available. See the [RestQuery Guide](rest-query.md#setup-and-inheritance) for router configuration and endpoint overrides.

```typescript
import { RiaoSearchEndpoint } from '@riao/rest';

class UserSearchEndpoint extends RiaoSearchEndpoint<User> {}
```

Search takes `POST /search` relative to its router path. Client-supplied column names must be mapped keys in `columns`, `where`, `groupBy`, `order`, and aggregates. See [column mapping](rest-query.md#column-mapping) for the shared allow-list and join configuration.

## Request Body

The search endpoint accepts POST requests. For example, to select and filter individual records:

```json
{
	"columns": ["id", "name", "email"],
	"where": [
		{
			"column": "email",
			"operator": "LIKE",
			"value": "%@example.com"
		}
	],
	"order": {
		"name": "ASC",
		"email": "DESC"
	},
	"limit": 50,
	"offset": 0
}
```

To aggregate instead, select grouped fields and provide `groupBy` together with `aggregates`:

```json
{
	"columns": ["email"],
	"groupBy": ["email"],
	"aggregates": [
		{
			"column": "id",
			"function": "count",
			"alias": "total_users"
		}
	],
	"order": { "email": "DESC" },
	"limit": 50
}
```

All parameters are optional. If not provided, defaults will be applied. The examples assume the corresponding fields are mapped in your `RestQuery`.

## Columns Parameter

The `columns` parameter specifies which columns to retrieve in the response.

**Type:** `string[]`	
**Optional:** Yes	
**Default:** All mapped columns without joins when no grouping is requested; grouping keys and aggregates when grouping is requested.

### Example

```json
{
	"columns": ["id", "name", "email"]
}
```

This returns only the specified columns for each record. Columns must be keys in the effective `RestQuery.mapColumns()`. Filtering and sorting by a mapped field do not implicitly select it.

## Where Parameter

The `where` parameter defines filter conditions to retrieve records matching specific criteria.

**Type:** `RiaoSearchCondition[]`

Each condition has:
- `column` (string, required): Column name from your column map
- `operator` (string, required): One of `=`, `<`, `<=`, `>`, `>=`, `LIKE`, `INARRAY`, `BETWEEN`
- `value` (string|number|boolean|null): The value to compare; not used by `BETWEEN`
- `minValue` (string|number): Required for `BETWEEN`, minimum value
- `maxValue` (string|number): Required for `BETWEEN`, maximum value

### Supported Operators

#### Equality (`=`)
Exact match comparison.

```json
{
	"column": "status",
	"operator": "=",
	"value": "active"
}
```

#### Comparison (`<`, `<=`, `>`, `>=`)
Numeric or date comparisons.

```json
[
	{
		"column": "age",
		"operator": ">=",
		"value": 18
	},
	{
		"column": "createdAt",
		"operator": ">",
		"value": "2024-01-01"
	}
]
```

#### Pattern Matching (`LIKE`)
Partial string matching using SQL LIKE syntax. Use `%` as wildcard.

```json
{
	"column": "email",
	"operator": "LIKE",
	"value": "%@example.com"
}
```

#### Array Matching (`INARRAY`)
Check if value is in a list of values. Can pass comma-separated string or array.

```json
{
	"column": "status",
	"operator": "INARRAY",
	"value": "active,pending,pending_review"
}
```

Or:

```json
{
	"column": "status",
	"operator": "INARRAY",
	"value": ["active", "pending"]
}
```

#### Range Matching (`BETWEEN`)
Find values within a range (inclusive).

```json
{
	"column": "price",
	"operator": "BETWEEN",
	"value": null,
	"minValue": 10.99,
	"maxValue": 99.99
}
```

### Multiple Conditions

Multiple where conditions are combined with `AND` logic:

```json
{
	"where": [
		{
			"column": "status",
			"operator": "=",
			"value": "active"
		},
		{
			"column": "age",
			"operator": ">=",
			"value": 18
		},
		{
			"column": "email",
			"operator": "LIKE",
			"value": "%@example.com"
		}
	]
}
```

This returns records where status=active AND age>=18 AND email LIKE %@example.com

## Aggregates Parameter

The `aggregates` parameter enables aggregation functions on columns, useful for summarization and analytics.

**Type:** `RiaoAggregateColumn[]`

Each aggregate has:
- `column` (string, required): Column to aggregate
- `function` (string, required): One of `count`, `sum`, `avg`, `min`, `max`
- `alias` (string, optional): Custom name for the result column

**Important:** When using aggregates, you must also specify `groupBy` with at least one column.

### Supported Functions

#### Count (`count`)
Count the number of records. The current implementation uses `COUNT(*)`; it does not count only non-null values for the specified column.

```json
{
	"column": "id",
	"function": "count",
	"alias": "total_records"
}
```

#### Sum (`sum`)
Sum numeric values.

```json
{
	"column": "price",
	"function": "sum",
	"alias": "total_price"
}
```

#### Average (`avg`)
Calculate the average of numeric values.

```json
{
	"column": "price",
	"function": "avg",
	"alias": "avg_price"
}
```

#### Minimum (`min`)
Find the minimum value.

```json
{
	"column": "price",
	"function": "min",
	"alias": "min_price"
}
```

#### Maximum (`max`)
Find the maximum value.

```json
{
	"column": "price",
	"function": "max",
	"alias": "max_price"
}
```

### Example with Aggregates

```json
{
	"columns": ["category"],
	"aggregates": [
		{
			"column": "id",
			"function": "count",
			"alias": "product_count"
		},
		{
			"column": "price",
			"function": "avg",
			"alias": "average_price"
		}
	],
	"groupBy": ["category"]
}
```

Response:

```json
{
	"records": [
		{
			"category": "Electronics",
			"product_count": 42,
			"average_price": 299.99
		},
		{
			"category": "Books",
			"product_count": 156,
			"average_price": 15.99
		}
	],
	"count": 2
}
```

## Group By Parameter

The `groupBy` parameter groups results by one or more columns.

**Type:** `string[]`	
**Required:** Yes, when using aggregates
**Default:** None

When grouping, you typically want to include the groupBy columns in your results along with aggregates. With no explicit `columns`, grouping keys and aggregates are selected automatically. With explicit `columns`, only those columns and aggregates are selected; grouping keys are not automatically added.

```json
{
	"columns": ["status", "created_date"],
	"groupBy": ["status", "created_date"],
	"aggregates": [
		{
			"column": "id",
			"function": "count",
			"alias": "count"
		}
	]
}
```

**Note:** Nonempty `aggregates` and `groupBy` must be supplied together. Empty arrays are treated as omitted; both empty means no grouping or aggregation.

## Ordering Parameter

Control the sort order of results using either the `order` parameter for multiple sort columns.

### Order

Use the `order` parameter to sort by multiple columns with different directions.

**Type:** `RiaoOrder`

#### Example: Sort by Multiple Columns

```json
{
	"order": {
		"status": "ASC",
		"createdAt": "DESC"
	}
}
```

This returns results sorted first by status (ascending), then by creation date (descending) within each status group.

## Pagination

Control which results are returned using `limit` and `offset`.

**Types:**
- `limit` (number, optional): Maximum number of records to return. Default: 1000
- `offset` (number, optional): Number of records to skip. Default: 0

### Example

```json
{
	"limit": 25,
	"offset": 0
}
```

Get the first 25 records.

```json
{
	"limit": 25,
	"offset": 25
}
```

Get records 26-50 (second page with 25 items per page).

**Best Practice:** Always use reasonable limits to avoid overloading the server. Typical values are 10-100 per page.

## Joined-field example

With a router query that maps `postAuthorEmail` and `commentAuthorEmail` through joins, Search can select and filter by those public keys:

```json
{
	"columns": ["id", "content", "postAuthorEmail", "commentAuthorEmail"],
	"where": [
		{
			"column": "postAuthorEmail",
			"operator": "=",
			"value": "author@example.com"
		}
	],
	"order": { "id": "ASC" },
	"limit": 25
}
```

See [joins in the RestQuery Guide](rest-query.md#joins) for the map and join definitions behind this example.

## Response Format

All search endpoint responses follow this format:

```json
{
	"records": [
		{
			"id": 1,
			"name": "John Doe",
			"email": "john@example.com"
		}
	],
	"count": 148
}
```

**Fields:**
- `records` (array): Array of matching records with requested columns
- `count` (number): Total matching records before pagination; when grouping is requested, the number of distinct groups instead.

## Complete Examples

### Example 1: Simple Search with Filtering

Find all active users with gmail addresses, sorted by name:

```json
{
	"where": [
		{
			"column": "status",
			"operator": "=",
			"value": "active"
		},
		{
			"column": "email",
			"operator": "LIKE",
			"value": "%@gmail.com"
		}
	],
	"order": { "name": "ASC" },
	"limit": 50
}
```

### Example 2: Pagination

Get the second page of results:

```json
{
	"limit": 20,
	"offset": 20
}
```

### Example 3: Column Selection

Return only specific fields:

```json
{
	"columns": ["id", "email"],
	"limit": 100
}
```

### Example 4: Aggregation with Grouping

Count users by status:

```json
{
	"columns": ["status"],
	"groupBy": ["status"],
	"aggregates": [
		{
			"column": "id",
			"function": "count",
			"alias": "count"
		}
	]
}
```

Response:

```json
{
	"records": [
		{ "status": "active", "count": 1250 },
		{ "status": "inactive", "count": 340 },
		{ "status": "pending", "count": 89 }
	],
	"count": 3
}
```

### Example 5: Complex Query

Advanced search with filters, aggregates, and sorting:

```json
{
	"columns": ["category", "status"],
	"where": [
		{
			"column": "price",
			"operator": ">=",
			"value": 50
		},
		{
			"column": "status",
			"operator": "INARRAY",
			"value": "available,limited"
		},
		{
			"column": "createdAt",
			"operator": "BETWEEN",
			"minValue": "2024-01-01",
			"maxValue": "2024-12-31"
		}
	],
	"groupBy": ["category", "status"],
	"aggregates": [
		{
			"column": "id",
			"function": "count",
			"alias": "count"
		},
		{
			"column": "price",
			"function": "avg",
			"alias": "avg_price"
		},
		{
			"column": "price",
			"function": "sum",
			"alias": "total_value"
		}
	],
	"order": { "category": "ASC" },
	"limit": 100
}
```

### Example 6: Custom Filtering with Conditions

Find products in price range with specific categories:

```json
{
	"columns": ["id", "name", "price", "category"],
	"where": [
		{
			"column": "price",
			"operator": "BETWEEN",
			"minValue": 10,
			"maxValue": 100
		},
		{
			"column": "category",
			"operator": "INARRAY",
			"value": "electronics,books,clothing"
		}
	],
	"order": { "price": "ASC" },
	"limit": 30
}
```

### Example 7: Multiple Column Sorting

Sort users by multiple criteria - status first, then by join date (newest first), then by name:

```json
{
	"columns": ["id", "name", "email", "status", "joinedDate"],
	"order": {
		"status": "ASC",
		"joinedDate": "DESC",
		"name": "ASC"
	},
	"limit": 50
}
```

Response:

```json
{
	"records": [
		{ "id": 5, "name": "Alice Smith", "email": "alice@example.com", "status": "active", "joinedDate": "2024-11-15" },
		{ "id": 8, "name": "Bob Johnson", "email": "bob@example.com", "status": "active", "joinedDate": "2024-10-20" },
		{ "id": 12, "name": "Carol Davis", "email": "carol@example.com", "status": "inactive", "joinedDate": "2024-09-10" }
	],
	"count": 1250
}
```

Notice how results are first grouped by status (active before inactive), then within each status sorted by join date (newest first), and finally by name alphabetically.

## Error Handling

The search endpoint validates input and returns appropriate errors:

- **Invalid column**: Returns 422 with message "Column \"X\" is not a valid selectable column."
- **Invalid operator**: Returns 422 with validation error
- **Missing groupBy with aggregates**: Returns 422 with message "At least one groupBy column is required when using aggregates."
- **Duplicate aggregates**: Returns 422 with message "Duplicate aggregate alias or column \"X\"."
- **Missing BETWEEN boundaries**: Returns 422 with message "BETWEEN operator requires both minValue and maxValue for column \"X\"."

## Best Practices

1. **Define a shared column map** - See [RestQuery mapping](rest-query.md#column-mapping); the default exposes only `id`.
2. **Use reasonable limits** - Default is 1000, but consider 10-100 for API responses.
3. **Handle validation errors** - The endpoint validates input; handle errors gracefully in client code.
4. **Index columns used in where clauses** - This improves query performance significantly.
5. **Be careful with large aggregations** - COUNT(*) on very large tables can be slow.
6. **Use pagination** - Combine with limit/offset to handle large result sets.
7. **Group before aggregating** - Aggregates require nonempty `groupBy`.
