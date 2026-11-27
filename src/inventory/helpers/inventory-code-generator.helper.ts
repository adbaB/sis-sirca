import { EntityManager } from 'typeorm';
import { SystemCounter } from '../../common/entities/system-counter.entity';
import { generateNextSequentialCode } from './inventory-conversion.helper';

export async function allocateSequentialCode(
  em: EntityManager,
  counterKey: string,
  prefix: string,
  pad: number,
  existsFn: (candidate: string) => Promise<boolean>,
): Promise<string> {
  const counterRepo = em.getRepository(SystemCounter);
  let counter = await counterRepo.findOne({
    where: { key: counterKey },
    lock: { mode: 'pessimistic_write' },
  });

  if (!counter) {
    counter = counterRepo.create({ key: counterKey, value: 1 });
  }

  let serial = counter.value;
  let candidate = generateNextSequentialCode(prefix, serial, pad);

  while (await existsFn(candidate)) {
    serial += 1;
    candidate = generateNextSequentialCode(prefix, serial, pad);
  }

  counter.value = serial + 1;
  await counterRepo.save(counter);

  return candidate;
}
