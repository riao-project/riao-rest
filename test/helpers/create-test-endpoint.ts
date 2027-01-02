/**
 * Test helper to create endpoint instances with proper DI setup.
 * Mocks the container to allow testing endpoint methods without
 * going through the full router initialization.
 */

import { DependencyContainer } from 'hidi';
import { ApiRequest, ApiResponse } from 'api-machine';

import { RiaoEndpoint } from '../../src/endpoints/base-endpoint';
import { DatabaseRecordWithId } from '../../src/endpoints';
import { RiaoColumnMap } from '../../src/query/column-map';
import { RestQuery } from '../../src/query';

/**
 * Creates a test endpoint instance with DI container set up.
 * Allows tests to call endpoint methods like getQuery()
 * with proper initialization.
 *
 * Usage:
 *   const endpoint = createTestEndpoint(TestSearchEndpoint);
 *   const query = await endpoint['getQuery'](request);
 */
export function createTestEndpoint<
	T extends DatabaseRecordWithId,
	E extends RiaoEndpoint<T>,
>(EndpointClass: new () => E, columnMap?: RiaoColumnMap<T>): E {
	const endpoint = new EndpointClass();
	const container = new DependencyContainer();

	// Register a mock repo (not used in most unit tests, but required by
	// inject())
	container.register('repo', null);

	if (columnMap) {
		container.registerInstance(RestQuery, new class extends RestQuery<T> {
			override mapColumns() {
				return columnMap;
			}
		}());
	}

	// Set the container on the endpoint
	// eslint-disable-next-line @typescript-eslint/no-explicit-any
	endpoint.container = container;

	// Call inject to initialize endpoint (columnMap, etc.)
	endpoint.inject();

	return endpoint;
}

export function createTestRequest(
	properties: Partial<Pick<ApiRequest, 'query' | 'body' | 'params'>>
) {
	return jasmine.createSpyObj<ApiRequest>('request', ['get'], properties);
}

export function createTestResponse() {
	return jasmine.createSpyObj<ApiResponse>('response', ['send']);
}
