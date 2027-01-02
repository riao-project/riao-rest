import { QueryRepository } from '@riao/dbal';
import { BaseApiRouter } from 'api-machine';
import { DatabaseRecordWithId } from '../endpoints';
import { DefaultRestQuery, RestQuery, RestQueryBuilder } from '../query';

export abstract class RiaoRouter<
	T extends DatabaseRecordWithId = DatabaseRecordWithId,
> extends BaseApiRouter {
	repo?: QueryRepository<T>;

	restQuery?: { new (): RestQuery<T> };
	restQueryInstance!: RestQuery<T>;

	protected restQueryBuilder = RestQueryBuilder;
	protected restQueryBuilderInstance!: RestQueryBuilder<T>;

	public override inject(): void {
		super.inject();

		if (this.repo) {
			this.container.registerInstance('repo', this.repo);
		}

		// Rest query
		this.registerRestQuery();
	}

	protected registerRestQuery(): void {
		this.restQueryInstance = this.restQuery
			? new this.restQuery()
			: this.container.get<RestQuery<T>>(RestQuery) ||
				new DefaultRestQuery<T>();
		this.container.registerInstance(RestQuery, this.restQueryInstance);
		this.restQueryBuilderInstance = new this.restQueryBuilder({
			restQuery: this.restQueryInstance,
		});
	}
}
