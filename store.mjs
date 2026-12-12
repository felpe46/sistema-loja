import { openDatabase } from './backend/infrastructure/database.mjs';
import { createRepositories } from './backend/infrastructure/repositories.mjs';
import { inventoryRepository } from './backend/infrastructure/inventory-repository.mjs';
import * as security from './backend/infrastructure/security.mjs';
import { createStore } from './backend/application/store.mjs';
export { Problem, check } from './backend/domain/validation.mjs';
process.env.TZ = 'America/Maceio';
export function openStore(file, clock = Date.now) {
  const database = openDatabase(file);
  return createStore({
    database,
    repositories: createRepositories(database),
    stockRepository: inventoryRepository(database),
    security,
    clock,
  });
}
