import { SetMetadata } from '@nestjs/common';

export const IS_PUBLIC_KEY = 'isPublic';

/** Marca una ruta (o un controlador entero) como abierta: el guard JWT global no la exige. */
export const Public = () => SetMetadata(IS_PUBLIC_KEY, true);
