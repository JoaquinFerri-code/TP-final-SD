import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import { paginate, PaginationQueryDto, toSkipTake } from './pagination';

function parse(query: Record<string, string | undefined>) {
  const dto = plainToInstance(PaginationQueryDto, query);
  return { dto, errors: validateSync(dto) };
}

describe('pagination', () => {
  it('usa page=1 y limit=20 por defecto', () => {
    const { dto, errors } = parse({});

    expect(errors).toHaveLength(0);
    expect(dto).toMatchObject({ page: 1, limit: 20 });
  });

  it('convierte los strings del query a números', () => {
    const { dto } = parse({ page: '3', limit: '10' });

    expect(dto).toMatchObject({ page: 3, limit: 10 });
  });

  it.each([{ page: '0' }, { limit: '0' }, { limit: '101' }, { page: 'abc' }])(
    'rechaza %p',
    (query) => {
      expect(parse(query).errors.length).toBeGreaterThan(0);
    },
  );

  it('calcula skip/take y arma { data, meta }', () => {
    const query = { page: 3, limit: 10 };

    expect(toSkipTake(query)).toEqual({ skip: 20, take: 10 });
    expect(paginate(['a'], 21, query)).toEqual({
      data: ['a'],
      meta: { page: 3, limit: 10, total: 21 },
    });
  });
});
