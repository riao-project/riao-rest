import 'jasmine';
import { QueryRepository } from '@riao/dbal';
import { NotFoundError } from 'api-machine';
import { env } from '../../env';
import { repo, User } from '../../../examples/quick-start';
import { RiaoGetOneEndpoint } from '../../../src/endpoints';
import {
	createTestEndpoint,
	createTestRequest,
	createTestResponse,
} from '../../helpers/create-test-endpoint';

describe('GetOneUserEndpoint (integration)', () => {
	it('retrieves a single user by id', async () => {
		const email = `getone+${Date.now()}@example.com`;
		const name = 'Get One User';

		// Create a test user
		const created = await repo.insertOne({
			record: {
				name,
				email,
			},
		});

		const url = `${env.API_URL}/users/${created.id}`;
		const res = await fetch(url, {
			method: 'GET',
			headers: { 'Content-Type': 'application/json' },
		});

		expect(res.status).toBe(200);

		const body = (await res.json()) as User;
		expect(body).toBeDefined();
		if (created && created.id) {
			expect(body.id).toBe(created.id);
		}
		expect(body.email).toBe(email);
		expect(body.name).toBe(name);
	});

	it('returns 404 when user does not exist', async () => {
		const url = `${env.API_URL}/users/99999`;

		const res = await fetch(url, {
			method: 'GET',
			headers: { 'Content-Type': 'application/json' },
		});

		expect(res.status).toBe(404);
	});

	it('should have correct endpoint configuration', async () => {
		const endpoint = new RiaoGetOneEndpoint<User>();

		expect(endpoint.path).toBe('/:id');
		expect(endpoint.getErrors().not_found).toBeDefined();
	});

	it('applies the id filter and reports absent records', async () => {
		const endpoint = createTestEndpoint(RiaoGetOneEndpoint<User>);
		const repository = jasmine.createSpyObj<QueryRepository<User>>('repo', [
			'findOne',
		]);
		repository.findOne.and.resolveTo(null);
		endpoint.repo = repository;

		await expectAsync(
			endpoint.handle(
				createTestRequest({ params: { id: '42' } }),
				createTestResponse(),
				jasmine.createSpy()
			)
		).toBeRejectedWith(jasmine.any(NotFoundError));

		const query = repository.findOne.calls.mostRecent().args[0];
		expect(query.limit).toBe(1);
		expect(query.offset).toBe(0);

		const conditions: unknown[] = Array.isArray(query.where)
			? query.where
			: [];
		expect(conditions[0]).toEqual({ id: '42' });
		expect<unknown>(query.columns).toEqual([{ column: 'id', as: 'id' }]);
	});

	it('returns the matching record', async () => {
		const endpoint = createTestEndpoint(RiaoGetOneEndpoint<{ id: string }>);
		const repository = jasmine.createSpyObj<
			QueryRepository<{ id: string }>
		>('repo', ['findOne']);
		const record = { id: '42' };

		repository.findOne.and.resolveTo(record);
		endpoint.repo = repository;

		const result = await endpoint.handle(
			createTestRequest({ params: { id: '42' } }),
			createTestResponse(),
			jasmine.createSpy()
		);

		expect(result).toBe(record);
	});
});
