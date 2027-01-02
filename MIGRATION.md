# Migration Guide

## [4.x.x -> 5.x.x]

Retrieval endpoints (`RiaoGetListEndpoint`, `RiaoGetOneEndpoint`, and `RiaoSearchEndpoint`) now use a shared `RestQuery` inherited from the router.
Without a configured query, only `id` is exposed rather than all database fields.

- Replace and move `RiaoSearchEndpoint.getColumnMap()` to `RestQuery.mapColumns()`. Configure `restQuery` on the router, or override it on a specific endpoint.
- Replace `RiaoSearchEndpoint.appendWhere()` with `RestQuery.baseWhere()`.
- Ensure front-end queries reference mapped API keys, not raw database columns. This includes GetList's `orderBy` as well as Search filters, sorting, grouping, and aggregates.
- Search grouping without explicit `columns` now selects grouping keys and aggregates, not every mapped non-join column. Explicit `columns` remain explicit; grouping keys are not automatically added to that projection.

See the [RestQuery Guide](docs/rest-query.md#setup-and-inheritance) for configuration and the [Search Endpoint Guide](docs/search-endpoint.md) for request examples.
