import { DefaultRestQuery, RestQuery, RestQueryBuilder } from '../query';
import { DatabaseRecordWithId } from '@riao/rest-contract';
import { RiaoEndpoint } from './base-endpoint';

export abstract class RiaoQueryEndpoint<
	T extends DatabaseRecordWithId,
> extends RiaoEndpoint<T> {
	protected restQuery?: { new (): RestQuery<T> };
	protected restQueryInstance!: RestQuery<T>;
	protected restQueryBuilder = RestQueryBuilder;

	public override inject(): void {
		super.inject();

		// Rest query
		this.registerRestQuery();
	}

	protected registerRestQuery(): void {
		this.restQueryInstance = this.restQuery
			? new this.restQuery()
			: this.container.get<RestQuery<T>>(RestQuery) ||
				new DefaultRestQuery<T>();
	}
}
