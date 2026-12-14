import { readTestDbContext, registerTestDbNamespace } from "./test-database-registry"

// Projet server-isolated : inscription seule. Le teardown du projet server, s'il tourne, supprime ces bases ;
// sinon le registre permet de les retrouver quand le worktree disparaît.
export default async () => {
  await registerTestDbNamespace(readTestDbContext())
}
