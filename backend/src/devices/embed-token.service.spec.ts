import { Pet } from '@prisma/client';
import { createInMemoryPetsPrisma } from '../../test/fakes/in-memory-pets.prisma';
import {
  createOvenbirdGatewayMock,
  OvenbirdGatewayMock,
} from '../../test/ovenbird.mock';
import { AppProblem } from '../common/errors/app-problem';
import { translateOvenbirdError } from '../ovenbird/ovenbird.errors';
import { OvenbirdGateway } from '../ovenbird/ovenbird.gateway';
import { PetsService } from '../pets/pets.service';
import { clampTtlS, EmbedTokenService } from './embed-token.service';

const ANA = 'user-ana';
const BETO = 'user-beto';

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

describe('EmbedTokenService', () => {
  let service: EmbedTokenService;
  let petsService: PetsService;
  let ovenbird: OvenbirdGatewayMock;
  let pets: Pet[];

  beforeEach(() => {
    const fake = createInMemoryPetsPrisma();
    pets = fake.pets;
    ovenbird = createOvenbirdGatewayMock();
    ovenbird.createEmbedToken.mockResolvedValue({
      token: 'tok-123',
      expiresAt: new Date('2026-11-24T20:15:00.000Z'),
    });
    petsService = new PetsService(fake.prisma);
    service = new EmbedTokenService(
      fake.prisma,
      petsService,
      ovenbird as unknown as OvenbirdGateway,
    );
  });

  /** Mascota del usuario, con collar si se pasa `deviceId`. */
  const newPet = async (userId: string, deviceId: string | null = null) => {
    const pet = await petsService.create(userId, {
      name: 'Firulais',
      species: 'dog',
    });
    pets.find((p) => p.id === pet.id)!.deviceId = deviceId;
    return pet.id;
  };

  describe('sin deviceIds ni petId', () => {
    it('usa todos los collares vinculados del usuario (no los de otros)', async () => {
      await newPet(ANA, 'dev-a1');
      await newPet(ANA); // sin collar
      await newPet(ANA, 'dev-a2');
      await newPet(BETO, 'dev-b1');

      const result = await service.create(ANA, {});

      expect(result).toEqual({
        token: 'tok-123',
        expiresAt: '2026-11-24T20:15:00.000Z',
      });
      expect(ovenbird.createEmbedToken).toHaveBeenCalledTimes(1);
      const [ids, ttlS] = ovenbird.createEmbedToken.mock.calls[0];
      expect([...ids].sort()).toEqual(['dev-a1', 'dev-a2']);
      expect(ttlS).toBe(900);
    });

    it('deviceIds vacío o null cuenta como "no vino"', async () => {
      await newPet(ANA, 'dev-a1');

      await service.create(ANA, { deviceIds: [] });
      await service.create(ANA, { deviceIds: null, petId: null });

      expect(ovenbird.createEmbedToken.mock.calls).toEqual([
        [['dev-a1'], 900],
        [['dev-a1'], 900],
      ]);
    });

    it('como máximo 50 collares (los de las mascotas más nuevas)', async () => {
      for (let i = 1; i <= 52; i++) {
        await newPet(ANA, `dev-${String(i).padStart(2, '0')}`);
      }

      await service.create(ANA, {});

      const [ids] = ovenbird.createEmbedToken.mock.calls[0];
      expect(ids).toHaveLength(50);
      expect(ids).not.toContain('dev-01');
      expect(ids).not.toContain('dev-02');
      expect(ids).toContain('dev-52');
    });

    it('sin collares vinculados → 409 NO_LINKED_DEVICES, sin llamar a Ovenbird', async () => {
      await newPet(ANA);
      await newPet(BETO, 'dev-b1');

      await expectProblem(service.create(ANA, {}), 409, 'NO_LINKED_DEVICES');
      expect(ovenbird.createEmbedToken).not.toHaveBeenCalled();
    });
  });

  describe('con petId', () => {
    it('usa el collar de esa mascota', async () => {
      await newPet(ANA, 'dev-a1');
      const petId = await newPet(ANA, 'dev-a2');

      await service.create(ANA, { petId });

      expect(ovenbird.createEmbedToken).toHaveBeenCalledWith(['dev-a2'], 900);
    });

    it('mascota sin collar → 409 NO_LINKED_DEVICES', async () => {
      await newPet(ANA, 'dev-a1');
      const petId = await newPet(ANA);

      await expectProblem(
        service.create(ANA, { petId }),
        409,
        'NO_LINKED_DEVICES',
      );
      expect(ovenbird.createEmbedToken).not.toHaveBeenCalled();
    });

    it('mascota ajena o inexistente → 404 PET_NOT_FOUND', async () => {
      const betoPet = await newPet(BETO, 'dev-b1');

      await expectProblem(
        service.create(ANA, { petId: betoPet }),
        404,
        'PET_NOT_FOUND',
      );
      await expectProblem(
        service.create(ANA, { petId: 'no-existe' }),
        404,
        'PET_NOT_FOUND',
      );
      expect(ovenbird.createEmbedToken).not.toHaveBeenCalled();
    });
  });

  describe('con deviceIds', () => {
    it('todos vinculados a mascotas del usuario → token para esos (sin repetidos)', async () => {
      await newPet(ANA, 'dev-a1');
      await newPet(ANA, 'dev-a2');
      await newPet(ANA, 'dev-a3');

      await service.create(ANA, { deviceIds: ['dev-a1', 'dev-a3', 'dev-a1'] });

      expect(ovenbird.createEmbedToken).toHaveBeenCalledWith(
        ['dev-a1', 'dev-a3'],
        900,
      );
    });

    it('uno vinculado a otro usuario → 403 DEVICE_NOT_OWNED', async () => {
      await newPet(ANA, 'dev-a1');
      await newPet(BETO, 'dev-b1');

      await expectProblem(
        service.create(ANA, { deviceIds: ['dev-a1', 'dev-b1'] }),
        403,
        'DEVICE_NOT_OWNED',
      );
      expect(ovenbird.createEmbedToken).not.toHaveBeenCalled();
    });

    it('uno sin vincular a ninguna mascota → 403 DEVICE_NOT_OWNED', async () => {
      await newPet(ANA, 'dev-a1');

      await expectProblem(
        service.create(ANA, { deviceIds: ['dev-libre'] }),
        403,
        'DEVICE_NOT_OWNED',
      );
    });

    it('con petId también: se verifican los dos y el token cubre ambos', async () => {
      const petId = await newPet(ANA, 'dev-a1');
      await newPet(ANA, 'dev-a2');
      await newPet(BETO, 'dev-b1');

      await service.create(ANA, { petId, deviceIds: ['dev-a2', 'dev-a1'] });
      expect(ovenbird.createEmbedToken).toHaveBeenCalledWith(
        ['dev-a1', 'dev-a2'],
        900,
      );

      await expectProblem(
        service.create(ANA, { petId, deviceIds: ['dev-b1'] }),
        403,
        'DEVICE_NOT_OWNED',
      );
    });

    it('petId + 50 deviceIds distintos (51 en total) → 400 VALIDATION_ERROR', async () => {
      const petId = await newPet(ANA, 'dev-pet');
      const ids: string[] = [];
      for (let i = 1; i <= 50; i++) {
        ids.push(`dev-${i}`);
        await newPet(ANA, `dev-${i}`);
      }

      await expectProblem(
        service.create(ANA, { petId, deviceIds: ids }),
        400,
        'VALIDATION_ERROR',
      );
    });
  });

  describe('ttlS', () => {
    it.each([
      [undefined, 900],
      [null, 900],
      [60, 60],
      [0, 1],
      [-5, 1],
      [7200, 3600],
      [120.6, 121],
    ])('ttlS %p → %p', (input, expected) => {
      expect(clampTtlS(input)).toBe(expected);
    });

    it('se pasa a Ovenbird ya limitado', async () => {
      await newPet(ANA, 'dev-a1');

      await service.create(ANA, { ttlS: 99999 });

      expect(ovenbird.createEmbedToken).toHaveBeenCalledWith(['dev-a1'], 3600);
    });
  });

  it('la respuesta solo trae token y expiresAt (nada de credenciales)', async () => {
    await newPet(ANA, 'dev-a1');
    ovenbird.createEmbedToken.mockResolvedValue({
      token: 'tok-123',
      expiresAt: new Date('2026-11-24T20:15:00.000Z'),
      clientSecret: 'NO-DEBE-SALIR',
    } as never);

    const result = await service.create(ANA, {});

    expect(Object.keys(result).sort()).toEqual(['expiresAt', 'token']);
    expect(JSON.stringify(result)).not.toMatch(/secret/i);
  });

  it('error de Ovenbird → sale traducido (502 OVENBIRD_UNAVAILABLE)', async () => {
    await newPet(ANA, 'dev-a1');
    ovenbird.createEmbedToken.mockRejectedValue(
      translateOvenbirdError(new Error('ECONNREFUSED')),
    );

    await expectProblem(service.create(ANA, {}), 502, 'OVENBIRD_UNAVAILABLE');
  });
});
