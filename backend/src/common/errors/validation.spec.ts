import { ValidationError } from '@nestjs/common';
import { toFieldErrors, validationProblem } from './validation';

describe('validation', () => {
  it('aplana errores simples y anidados a { field, message }', () => {
    const errors: ValidationError[] = [
      {
        property: 'email',
        constraints: { isEmail: 'email must be an email' },
        children: [],
      },
      {
        property: 'address',
        children: [
          {
            property: 'city',
            constraints: { isString: 'city must be a string' },
            children: [],
          },
        ],
      },
    ];

    expect(toFieldErrors(errors)).toEqual([
      { field: 'email', message: 'email must be an email' },
      { field: 'address.city', message: 'city must be a string' },
    ]);
  });

  it('arma un 400 VALIDATION_ERROR', () => {
    const problem = validationProblem([
      {
        property: 'limit',
        constraints: { max: 'limit must not be greater than 100' },
        children: [],
      },
    ]).toProblem();

    expect(problem).toMatchObject({
      status: 400,
      code: 'VALIDATION_ERROR',
      errors: [
        { field: 'limit', message: 'limit must not be greater than 100' },
      ],
    });
  });
});
