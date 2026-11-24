import { PairingCode, Pet } from '@prisma/client';
import { createInMemoryPairingCodesPrisma } from '../../test/fakes/in-memory-pairing-codes.prisma';
import { createInMemoryPetsPrisma } from '../../test/fakes/in-memory-pets.prisma';
import {
  createOvenbirdGatewayMock,
  fakeDevice,
  OvenbirdGatewayMock,
} from '../../test/ovenbird.mock';
import { AppProblem } from '../common/errors/app-problem';
import { translateOvenbirdError } from '../ovenbird/ovenbird.errors';
import { OvenbirdGateway } from '../ovenbird/ovenbird.gateway';
import { PetsService } from '../pets/pets.service';
import { PrismaService } from '../prisma/prisma.service';
import { DevicesService, PAIRING_CODE_VALIDITY_MS } from './devices.service';

const ANA = 'user-ana';
const BETO = 'user-beto';
const PAGE = { page: 1, limit: 20 };

async function expectProblem(
  promise: Promise<unknown>,
  status: number,
  code: string,
) {
  const error = await promise.catch((e: unknown) => e);
  expect(error).toBeInstanceOf(AppProblem);
  expect((error as AppProblem).getStatus()).toBe(status);
  expect((error as AppProblem).code).toBe(code);
}

/** Error que el gateway real lanza cuando Ovenbird no conoce el dispositivo. */
const deviceNotFoundInOvenbird = () =>
  translateOvenbirdError(
    Object.assign(new Error('Dispositivo no encontrado'), {
      name: 'OvenbirdNotFoundError',
      status: 404,
    }),
  );

describe('DevicesService', () => {
  let service: DevicesService;
  let petsService: PetsService;
  let ovenbird: OvenbirdGatewayMock;
  let pets: Pet[];
  let pairingCodes: PairingCode[];

  beforeEach(() => {
    const petsFake = createInMemoryPetsPrisma();
    const codesFake = createInMemoryPairingCodesPrisma();
    pets = petsFake.pets;
    pairingCodes = codesFake.pairingCodes;
    const prisma = {
      ...petsFake.prisma,
      ...codesFake.prisma,
    } as unknown as PrismaService;
    ovenbird = createOvenbirdGatewayMock();
    petsService = new PetsService(prisma);
    service = new DevicesService(
      prisma,
      petsService,
      ovenbird as unknown as OvenbirdGateway,
    );
  });

  const newPet = (userId: string, name = 'Firulais') =>
    petsService.create(userId, { name, species: 'dog' });

  /** Código del usuario que vence en `expiresAt` (ventana `[expiresAt - 10 min, expiresAt]`). */
  const addCode = (userId: string, expiresAt: string) =>
    pairingCodes.push({
      id: `code-${pairingCodes.length + 1}`,
      userId,
      code: '000000',
      createdAt: new Date(Date.parse(expiresAt) - PAIRING_CODE_VALIDITY_MS),
      expiresAt: new Date(expiresAt),
    });

  const deviceAt = (deviceId: string, createdAt: string) =>
    fakeDevice({ deviceId, name: deviceId, createdAt: new Date(createdAt) });

  describe('createPairingCode', () => {
    it('pide el código a Ovenbird, lo guarda a nombre del usuario y lo devuelve en ISO', async () => {
      const expiresAt = new Date('2026-11-24T10:10:00.000Z');
      ovenbird.createPairingCode.mockResolvedValue({
        code: '482913',
        expiresAt,
      });

      const res = await service.createPairingCode(ANA, 'Collar de Firulais');

      expect(res).toEqual({
        code: '482913',
        expiresAt: '2026-11-24T10:10:00.000Z',
      });
      expect(ovenbird.createPairingCode).toHaveBeenCalledWith(
        'Collar de Firulais',
      );
      expect(pairingCodes).toEqual([
        expect.objectContaining({ userId: ANA, code: '482913', expiresAt }),
      ]);
    });

    it('sin label (o null) no le manda label a Ovenbird', async () => {
      await service.createPairingCode(ANA, null);
      await service.createPairingCode(ANA);

      expect(ovenbird.createPairingCode.mock.calls).toEqual([
        [undefined],
        [undefined],
      ]);
    });

    it('si Ovenbird falla, no guarda nada y sale el error traducido', async () => {
      ovenbird.createPairingCode.mockRejectedValue(
        translateOvenbirdError(new Error('fetch failed')),
      );

      await expectProblem(
        service.createPairingCode(ANA),
        502,
        'OVENBIRD_UNAVAILABLE',
      );
      expect(pairingCodes).toEqual([]);
    });
  });

  describe('list (regla 3)', () => {
    it('devuelve los vinculados del usuario y los libres aparecidos durante un código suyo', async () => {
      const anaPet = await newPet(ANA);
      const betoPet = await newPet(BETO, 'Michi');
      addCode(ANA, '2026-11-24T10:10:00.000Z');
      addCode(BETO, '2026-11-24T12:10:00.000Z');
      ovenbird.listAllDevices.mockResolvedValue([
        deviceAt('d-own', '2026-11-01T00:00:00.000Z'),
        deviceAt('d-beto', '2026-11-02T00:00:00.000Z'),
        deviceAt('d-new', '2026-11-24T10:05:00.000Z'),
        deviceAt('d-old', '2026-11-24T09:59:59.999Z'),
        deviceAt('d-late', '2026-11-24T10:10:00.001Z'),
        deviceAt('d-beto-new', '2026-11-24T12:05:00.000Z'),
      ]);
      await service.link(ANA, anaPet.id, 'd-own');
      await service.link(BETO, betoPet.id, 'd-beto');

      const ana = await service.list(ANA, PAGE);
      const beto = await service.list(BETO, PAGE);

      expect(ana).toEqual({
        data: [
          {
            deviceId: 'd-new',
            name: 'd-new',
            productId: 'ob.lora.unit',
            online: true,
            lastSeenAt: '2026-11-23T18:55:39.606Z',
            petId: null,
          },
          expect.objectContaining({ deviceId: 'd-own', petId: anaPet.id }),
        ],
        meta: { page: 1, limit: 20, total: 2 },
      });
      expect(beto.data.map((d) => [d.deviceId, d.petId])).toEqual([
        ['d-beto-new', null],
        ['d-beto', betoPet.id],
      ]);
    });

    it('incluye los bordes exactos de la ventana de 10 minutos', async () => {
      addCode(ANA, '2026-11-24T10:10:00.000Z');
      ovenbird.listAllDevices.mockResolvedValue([
        deviceAt('d-start', '2026-11-24T10:00:00.000Z'),
        deviceAt('d-end', '2026-11-24T10:10:00.000Z'),
      ]);

      const res = await service.list(ANA, PAGE);

      expect(res.data.map((d) => d.deviceId)).toEqual(['d-end', 'd-start']);
    });

    it('sin códigos del usuario, un dispositivo libre no aparece', async () => {
      ovenbird.listAllDevices.mockResolvedValue([
        deviceAt('d-free', '2026-11-24T10:05:00.000Z'),
      ]);

      await expect(service.list(ANA, PAGE)).resolves.toEqual({
        data: [],
        meta: { page: 1, limit: 20, total: 0 },
      });
    });

    it('un dispositivo libre deja de aparecer para los demás cuando otro lo vincula', async () => {
      addCode(ANA, '2026-11-24T10:10:00.000Z');
      addCode(BETO, '2026-11-24T10:12:00.000Z');
      ovenbird.listAllDevices.mockResolvedValue([
        deviceAt('d-shared', '2026-11-24T10:05:00.000Z'),
      ]);
      expect((await service.list(BETO, PAGE)).data).toHaveLength(1);

      const anaPet = await newPet(ANA);
      await service.link(ANA, anaPet.id, 'd-shared');

      expect((await service.list(BETO, PAGE)).data).toEqual([]);
      expect((await service.list(ANA, PAGE)).data[0].petId).toBe(anaPet.id);
    });

    it('pagina en memoria con total', async () => {
      addCode(ANA, '2026-11-24T10:10:00.000Z');
      ovenbird.listAllDevices.mockResolvedValue(
        [1, 2, 3, 4, 5].map((i) =>
          deviceAt(`d-${i}`, `2026-11-24T10:0${i}:00.000Z`),
        ),
      );

      const res = await service.list(ANA, { page: 2, limit: 2 });

      expect(res.data.map((d) => d.deviceId)).toEqual(['d-3', 'd-2']);
      expect(res.meta).toEqual({ page: 2, limit: 2, total: 5 });
    });

    it('sin dispositivos en Ovenbird → lista vacía', async () => {
      await expect(service.list(ANA, PAGE)).resolves.toEqual({
        data: [],
        meta: { page: 1, limit: 20, total: 0 },
      });
    });

    it('Ovenbird caído → 502 OVENBIRD_UNAVAILABLE', async () => {
      ovenbird.listAllDevices.mockRejectedValue(
        translateOvenbirdError(new Error('fetch failed')),
      );

      await expectProblem(service.list(ANA, PAGE), 502, 'OVENBIRD_UNAVAILABLE');
    });
  });

  describe('link (regla 4)', () => {
    it('vincula un dispositivo que existe en Ovenbird y devuelve el Pet', async () => {
      const pet = await newPet(ANA);

      const res = await service.link(ANA, pet.id, 'dev-1');

      expect(res).toMatchObject({ id: pet.id, deviceId: 'dev-1' });
      expect(res).not.toHaveProperty('ownerId');
      expect(ovenbird.getDevice).toHaveBeenCalledWith('dev-1');
      expect(pets[0].deviceId).toBe('dev-1');
    });

    it('mismo deviceId otra vez → 200 sin cambios (idempotente)', async () => {
      const pet = await newPet(ANA);
      const first = await service.link(ANA, pet.id, 'dev-1');
      ovenbird.getDevice.mockClear();

      const second = await service.link(ANA, pet.id, 'dev-1');

      expect(second).toEqual(first);
      expect(ovenbird.getDevice).not.toHaveBeenCalled();
    });

    it('dispositivo vinculado a otra mascota → 409 DEVICE_ALREADY_LINKED', async () => {
      const betoPet = await newPet(BETO);
      const anaPet = await newPet(ANA);
      const anaOtherPet = await newPet(ANA, 'Otro');
      await service.link(BETO, betoPet.id, 'dev-beto');
      await service.link(ANA, anaPet.id, 'dev-ana');

      await expectProblem(
        service.link(ANA, anaOtherPet.id, 'dev-beto'),
        409,
        'DEVICE_ALREADY_LINKED',
      );
      await expectProblem(
        service.link(ANA, anaOtherPet.id, 'dev-ana'),
        409,
        'DEVICE_ALREADY_LINKED',
      );
      expect(pets.find((p) => p.id === anaOtherPet.id)?.deviceId).toBeNull();
    });

    it('la mascota ya tiene otro dispositivo → 409 PET_ALREADY_HAS_DEVICE', async () => {
      const pet = await newPet(ANA);
      await service.link(ANA, pet.id, 'dev-1');

      await expectProblem(
        service.link(ANA, pet.id, 'dev-2'),
        409,
        'PET_ALREADY_HAS_DEVICE',
      );
      expect(pets[0].deviceId).toBe('dev-1');
    });

    it('dispositivo que no existe en Ovenbird → 404 DEVICE_NOT_FOUND', async () => {
      const pet = await newPet(ANA);
      ovenbird.getDevice.mockRejectedValue(deviceNotFoundInOvenbird());

      await expectProblem(
        service.link(ANA, pet.id, 'no-existe'),
        404,
        'DEVICE_NOT_FOUND',
      );
      expect(pets[0].deviceId).toBeNull();
    });

    it('mascota ajena → 404 PET_NOT_FOUND, sin consultar Ovenbird', async () => {
      const betoPet = await newPet(BETO);

      await expectProblem(
        service.link(ANA, betoPet.id, 'dev-1'),
        404,
        'PET_NOT_FOUND',
      );
      expect(ovenbird.getDevice).not.toHaveBeenCalled();
    });

    it('si otro pedido vincula el mismo collar mientras tanto → 409 DEVICE_ALREADY_LINKED', async () => {
      const anaPet = await newPet(ANA);
      const betoPet = await newPet(BETO);
      ovenbird.getDevice.mockImplementationOnce(async () => {
        pets.find((p) => p.id === betoPet.id)!.deviceId = 'dev-1';
        return fakeDevice({ deviceId: 'dev-1' });
      });

      await expectProblem(
        service.link(ANA, anaPet.id, 'dev-1'),
        409,
        'DEVICE_ALREADY_LINKED',
      );
    });

    it('si otro pedido le pone otro collar a la mascota mientras tanto → 409 PET_ALREADY_HAS_DEVICE', async () => {
      const anaPet = await newPet(ANA);
      ovenbird.getDevice.mockImplementationOnce(async () => {
        pets.find((p) => p.id === anaPet.id)!.deviceId = 'dev-otro';
        return fakeDevice({ deviceId: 'dev-1' });
      });

      await expectProblem(
        service.link(ANA, anaPet.id, 'dev-1'),
        409,
        'PET_ALREADY_HAS_DEVICE',
      );
    });
  });

  describe('link: solo collares que el usuario puede ver (regla 3)', () => {
    /** Dispositivo real (no virtual) que Ovenbird creó en `createdAt`. */
    const realDevice = (deviceId: string, createdAt: string) =>
      fakeDevice({ deviceId, metadata: {}, createdAt: new Date(createdAt) });

    const serve = (device: ReturnType<typeof realDevice>) =>
      ovenbird.getDevice.mockResolvedValue(device);

    it('collar real aparecido durante un código del usuario → 200', async () => {
      const pet = await newPet(ANA);
      addCode(ANA, '2026-11-24T10:10:00.000Z');
      serve(realDevice('dev-real', '2026-11-24T10:05:00.000Z'));

      await expect(
        service.link(ANA, pet.id, 'dev-real'),
      ).resolves.toMatchObject({ deviceId: 'dev-real' });
    });

    it('collar real sin ningún código del usuario → 404 DEVICE_NOT_FOUND', async () => {
      const pet = await newPet(ANA);
      serve(realDevice('dev-real', '2026-11-24T10:05:00.000Z'));

      await expectProblem(
        service.link(ANA, pet.id, 'dev-real'),
        404,
        'DEVICE_NOT_FOUND',
      );
      expect(pets[0].deviceId).toBeNull();
    });

    it('collar real aparecido fuera de la ventana del código → 404 DEVICE_NOT_FOUND', async () => {
      const pet = await newPet(ANA);
      addCode(ANA, '2026-11-24T10:10:00.000Z');
      serve(realDevice('dev-real', '2026-11-24T10:10:00.001Z'));

      await expectProblem(
        service.link(ANA, pet.id, 'dev-real'),
        404,
        'DEVICE_NOT_FOUND',
      );
    });

    it('collar real aparecido durante el código de otro usuario: solo ese usuario lo vincula', async () => {
      const anaPet = await newPet(ANA);
      const betoPet = await newPet(BETO);
      addCode(BETO, '2026-11-24T10:10:00.000Z');
      serve(realDevice('dev-beto', '2026-11-24T10:05:00.000Z'));

      await expectProblem(
        service.link(ANA, anaPet.id, 'dev-beto'),
        404,
        'DEVICE_NOT_FOUND',
      );
      await expect(
        service.link(BETO, betoPet.id, 'dev-beto'),
      ).resolves.toMatchObject({ deviceId: 'dev-beto' });
    });

    it('el 404 es idéntico al de un collar que no existe en Ovenbird', async () => {
      const pet = await newPet(ANA);
      serve(realDevice('dev-real', '2026-11-24T10:05:00.000Z'));
      const hidden = await service
        .link(ANA, pet.id, 'dev-real')
        .catch((e) => e);
      ovenbird.getDevice.mockRejectedValue(deviceNotFoundInOvenbird());
      const missing = await service.link(ANA, pet.id, 'x').catch((e) => e);

      expect((hidden as AppProblem).toProblem()).toEqual(
        (missing as AppProblem).toProblem(),
      );
    });

    it('excepción: un dispositivo virtual se vincula sin código', async () => {
      const pet = await newPet(ANA);
      ovenbird.getDevice.mockResolvedValue(
        fakeDevice({ deviceId: 'dev-virtual', metadata: { virtual: true } }),
      );

      await expect(
        service.link(ANA, pet.id, 'dev-virtual'),
      ).resolves.toMatchObject({ deviceId: 'dev-virtual' });
    });

    it('metadata.virtual tiene que ser exactamente true (no "true" ni 1)', async () => {
      const pet = await newPet(ANA);
      for (const virtual of ['true', 1]) {
        ovenbird.getDevice.mockResolvedValue(
          fakeDevice({ deviceId: 'dev-x', metadata: { virtual } }),
        );
        await expectProblem(
          service.link(ANA, pet.id, 'dev-x'),
          404,
          'DEVICE_NOT_FOUND',
        );
      }
    });
  });

  describe('unlink', () => {
    it('desvincula; después el collar se puede vincular a otra mascota', async () => {
      const pet = await newPet(ANA);
      const other = await newPet(ANA, 'Otro');
      await service.link(ANA, pet.id, 'dev-1');

      await service.unlink(ANA, pet.id);

      expect((await petsService.get(ANA, pet.id)).deviceId).toBeNull();
      await expect(service.link(ANA, other.id, 'dev-1')).resolves.toMatchObject(
        { deviceId: 'dev-1' },
      );
    });

    it('mascota sin collar → 404 DEVICE_NOT_LINKED', async () => {
      const pet = await newPet(ANA);

      await expectProblem(
        service.unlink(ANA, pet.id),
        404,
        'DEVICE_NOT_LINKED',
      );
    });

    it('mascota ajena → 404 PET_NOT_FOUND y el vínculo del otro queda intacto', async () => {
      const betoPet = await newPet(BETO);
      await service.link(BETO, betoPet.id, 'dev-beto');

      await expectProblem(
        service.unlink(ANA, betoPet.id),
        404,
        'PET_NOT_FOUND',
      );
      expect(pets[0].deviceId).toBe('dev-beto');
    });
  });
});
