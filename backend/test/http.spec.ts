import {
  Body,
  Controller,
  Get,
  INestApplication,
  Post,
  Query,
} from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { IsEmail } from 'class-validator';
import * as request from 'supertest';
import { configureApp } from '../src/app.setup';
import { CapabilitiesModule } from '../src/capabilities/capabilities.module';
import { PaginationQueryDto } from '../src/common/pagination/pagination';

class EchoDto {
  @IsEmail()
  email!: string;
}

/** Controlador solo para la prueba: ejercita el ValidationPipe global. */
@Controller('echo')
class EchoController {
  @Post()
  echo(@Body() body: EchoDto) {
    return body;
  }

  @Get()
  page(@Query() query: PaginationQueryDto) {
    return query;
  }
}

/** Prueba HTTP de la configuración común (sin base de datos). */
describe('API (configuración común)', () => {
  let app: INestApplication;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [CapabilitiesModule],
      controllers: [EchoController],
    }).compile();
    app = moduleRef.createNestApplication();
    configureApp(app);
    await app.init();
  });

  afterAll(() => app.close());

  it('GET /api/v1/capabilities', async () => {
    const res = await request(app.getHttpServer())
      .get('/api/v1/capabilities')
      .expect(200);

    expect(res.body).toEqual({ apiVersion: '1', variants: ['gps-quality'] });
  });

  it('una ruta inexistente responde 404 RFC 9457', async () => {
    const res = await request(app.getHttpServer())
      .get('/api/v1/no-existe')
      .expect(404);

    expect(res.headers['content-type']).toMatch(/^application\/problem\+json/);
    expect(res.body).toMatchObject({
      status: 404,
      code: 'NOT_FOUND',
      title: expect.any(String),
    });
    expect(res.body.type).toMatch(/^https:\/\//);
    expect(typeof res.body.detail).toBe('string');
  });

  it('un body inválido responde 400 VALIDATION_ERROR con errors[]', async () => {
    const res = await request(app.getHttpServer())
      .post('/api/v1/echo')
      .send({ email: 'no' })
      .expect(400);

    expect(res.headers['content-type']).toMatch(/^application\/problem\+json/);
    expect(res.body.code).toBe('VALIDATION_ERROR');
    expect(res.body.errors).toEqual([
      { field: 'email', message: expect.any(String) },
    ]);
  });

  it('whitelist descarta campos desconocidos sin rechazar', async () => {
    const res = await request(app.getHttpServer())
      .post('/api/v1/echo')
      .send({ email: 'a@b.com', extra: 1 })
      .expect(201);

    expect(res.body).toEqual({ email: 'a@b.com' });
  });

  it('pagina con defaults y valida limit', async () => {
    const ok = await request(app.getHttpServer())
      .get('/api/v1/echo')
      .expect(200);
    expect(ok.body).toEqual({ page: 1, limit: 20 });

    const bad = await request(app.getHttpServer())
      .get('/api/v1/echo?limit=500')
      .expect(400);
    expect(bad.body.errors[0].field).toBe('limit');
  });

  it('un JSON mal formado responde 400 RFC 9457', async () => {
    const res = await request(app.getHttpServer())
      .post('/api/v1/echo')
      .set('Content-Type', 'application/json')
      .send('{"email":')
      .expect(400);

    expect(res.headers['content-type']).toMatch(/^application\/problem\+json/);
    expect(res.body.status).toBe(400);
  });
});
