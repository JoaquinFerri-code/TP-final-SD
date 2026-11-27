import { api } from '../api';
import { loginRequest, registerRequest } from '../auth';
import {
  createPairingCode,
  linkDevice,
  listDevices,
  unlinkDevice,
} from '../devices';
import { createPet, deletePet, getPet } from '../pets';
import { ApiError } from '../problem';
import { clearSession, setAccessToken } from '../session';
import { DEMO_USER, resetMockUsers } from './auth';
import { MOCK_VIRTUAL_DEVICE_ID, resetMockDevices } from './devices';
import { resetMockPets } from './pets';

async function loginAsNewUser(email: string): Promise<void> {
  const token = await registerRequest({
    email,
    password: '12345678',
    name: 'Prueba',
  });
  setAccessToken(token.accessToken);
}

async function loginAsDemo(): Promise<void> {
  setAccessToken((await loginRequest(DEMO_USER)).accessToken);
}

function rejection(promise: Promise<unknown>): Promise<ApiError> {
  return promise.then(
    () => {
      throw new Error('se esperaba un error');
    },
    (error: ApiError) => error,
  );
}

beforeEach(() => {
  process.env.NEXT_PUBLIC_USE_MOCKS = 'true';
  global.fetch = jest.fn(() => {
    throw new Error('con datos de prueba no se llama al backend');
  }) as unknown as typeof fetch;
  clearSession();
  resetMockUsers();
  resetMockPets();
  resetMockDevices({ pairingDelayMs: 0 });
});

describe('collares de prueba', () => {
  it('sin códigos no se ve ningún collar (el virtual tampoco)', async () => {
    await loginAsDemo();
    expect(await listDevices()).toEqual({
      data: [],
      meta: { page: 1, limit: 100, total: 0 },
    });
  });

  it('un código hace aparecer un collar libre, que solo ve quien generó el código', async () => {
    await loginAsDemo();
    const code = await createPairingCode('Collar de Firulais');
    expect(code.code).toMatch(/^[A-Z0-9]{3}-[A-Z0-9]{3}$/);
    expect(Date.parse(code.expiresAt) - Date.now()).toBeGreaterThan(
      9 * 60 * 1000,
    );

    const { data } = await listDevices();
    expect(data).toEqual([
      expect.objectContaining({
        name: 'Collar de Firulais',
        petId: null,
        online: true,
      }),
    ]);

    await loginAsNewUser('otro@example.com');
    expect((await listDevices()).data).toEqual([]);
  });

  it('vincular, repetir (idempotente), los dos 409 y desvincular', async () => {
    await loginAsDemo();
    await createPairingCode();
    const [device] = (await listDevices()).data;

    const pet = await linkDevice('pet_demo_2', device.deviceId);
    expect(pet.deviceId).toBe(device.deviceId);
    expect((await linkDevice('pet_demo_2', device.deviceId)).deviceId).toBe(
      device.deviceId,
    );
    expect((await listDevices()).data[0].petId).toBe('pet_demo_2');

    expect(
      await rejection(linkDevice('pet_demo_1', device.deviceId)),
    ).toMatchObject({
      status: 409,
      code: 'DEVICE_ALREADY_LINKED',
    });
    expect(
      await rejection(linkDevice('pet_demo_2', MOCK_VIRTUAL_DEVICE_ID)),
    ).toMatchObject({
      status: 409,
      code: 'PET_ALREADY_HAS_DEVICE',
    });

    await unlinkDevice('pet_demo_2');
    expect((await getPet('pet_demo_2')).deviceId).toBeNull();
    expect(await rejection(unlinkDevice('pet_demo_2'))).toMatchObject({
      status: 404,
      code: 'DEVICE_NOT_LINKED',
    });
  });

  it('el virtual se vincula sin código; un collar ajeno o inexistente da 404', async () => {
    await loginAsNewUser('ajeno@example.com');
    await createPairingCode();
    await loginAsDemo();

    expect(
      await rejection(linkDevice('pet_demo_1', 'mock-collar-1')),
    ).toMatchObject({
      status: 404,
      code: 'DEVICE_NOT_FOUND',
    });
    expect(
      await rejection(linkDevice('pet_demo_1', 'no-existe')),
    ).toMatchObject({ code: 'DEVICE_NOT_FOUND' });
    expect(await rejection(linkDevice('pet_demo_1', '../x'))).toMatchObject({
      status: 400,
      code: 'VALIDATION_ERROR',
    });
    expect(
      await rejection(linkDevice('pet_ajena', MOCK_VIRTUAL_DEVICE_ID)),
    ).toMatchObject({ code: 'PET_NOT_FOUND' });

    await linkDevice('pet_demo_1', MOCK_VIRTUAL_DEVICE_ID);
    expect((await listDevices()).data).toEqual([
      expect.objectContaining({
        deviceId: MOCK_VIRTUAL_DEVICE_ID,
        petId: 'pet_demo_1',
      }),
    ]);
  });

  it('al borrar la mascota el collar queda libre', async () => {
    await loginAsNewUser('borra@example.com');
    await createPairingCode();
    const [device] = (await listDevices()).data;
    const pet = await createPet({ name: 'Luna', species: 'cat' });
    await linkDevice(pet.id, device.deviceId);
    await deletePet(pet.id);
    expect((await listDevices()).data).toEqual([
      expect.objectContaining({ deviceId: device.deviceId, petId: null }),
    ]);
  });

  it('el collar aparece recién después de la demora de emparejamiento', async () => {
    resetMockDevices({ pairingDelayMs: 60_000 });
    await loginAsDemo();
    await createPairingCode();
    expect((await listDevices()).data).toEqual([]);
  });
});

describe('POST /embed-token de prueba', () => {
  const post = (body: unknown) =>
    api.post<{ token: string; expiresAt: string }>('/embed-token', body);

  it('sin collares vinculados → 409 NO_LINKED_DEVICES', async () => {
    await loginAsDemo();
    const error = await rejection(post({}));
    expect(error).toMatchObject({ status: 409, code: 'NO_LINKED_DEVICES' });
  });

  it('sin parámetros cubre los collares del usuario; ttlS se limita a 1..3600', async () => {
    await loginAsDemo();
    await linkDevice('pet_demo_2', MOCK_VIRTUAL_DEVICE_ID);
    const token = await post({});
    expect(token.token).toBe(`mock-embed.${MOCK_VIRTUAL_DEVICE_ID}`);
    expect(Date.parse(token.expiresAt) - Date.now()).toBeGreaterThan(
      14 * 60 * 1000,
    );
    const long = await post({ ttlS: 99999 });
    expect(Date.parse(long.expiresAt) - Date.now()).toBeLessThanOrEqual(
      3600 * 1000,
    );
  });

  it('petId: ajena → 404; sin collar → 409; deviceIds ajenos → 403 DEVICE_NOT_OWNED', async () => {
    await loginAsDemo();
    await linkDevice('pet_demo_2', MOCK_VIRTUAL_DEVICE_ID);
    expect(await post({ petId: 'pet_demo_2' })).toMatchObject({
      token: `mock-embed.${MOCK_VIRTUAL_DEVICE_ID}`,
    });
    expect(await rejection(post({ petId: 'pet_demo_1' }))).toMatchObject({
      status: 409,
      code: 'NO_LINKED_DEVICES',
    });
    expect(await rejection(post({ petId: 'no-existe' }))).toMatchObject({
      status: 404,
      code: 'PET_NOT_FOUND',
    });
    expect(await rejection(post({ deviceIds: ['otro'] }))).toMatchObject({
      status: 403,
      code: 'DEVICE_NOT_OWNED',
    });

    await loginAsNewUser('otra@example.com');
    expect(
      await rejection(post({ deviceIds: [MOCK_VIRTUAL_DEVICE_ID] })),
    ).toMatchObject({
      status: 403,
      code: 'DEVICE_NOT_OWNED',
    });
  });
});
