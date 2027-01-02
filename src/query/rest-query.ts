import type { SelectQuery } from '@riao/dbal';
// eslint-disable-next-line max-len
import type { KeyValExpression } from '@riao/dbal/expression/key-val-expression';
import type { DatabaseRecordWithId } from '../endpoints/base-endpoint';
import type { RiaoColumnMap } from './column-map';

export abstract class RestQuery<T extends DatabaseRecordWithId> {
	public abstract mapColumns(): RiaoColumnMap<T>;

	public defaultQuery(): SelectQuery<T> {
		return {
			limit: 1000,
			offset: 0,
		};
	}

	public async baseWhere(): Promise<KeyValExpression[]> {
		return [];
	}
}

export class DefaultRestQuery<
	T extends DatabaseRecordWithId,
> extends RestQuery<T> {
	public mapColumns(): RiaoColumnMap<T> {
		return {
			id: { column: 'id' },
		};
	}
}
