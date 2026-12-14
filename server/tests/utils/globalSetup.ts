import { dropTestDatabases, readTestDbContext, registerTestDbNamespace } from "./test-database-registry"

export default async () => {
  const context = readTestDbContext()
  await registerTestDbNamespace(context)
  return async () => {
    await dropTestDatabases(context)
  }
}
