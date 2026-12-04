export interface FixtureIdentity {
  marker: string;
  name: string;
  image: string;
  task: string;
  context: string;
  endpoint: string;
}
export interface CleanupResult {
  removed: boolean;
  verified: boolean;
  id?: string;
  name?: string;
  proof?: string;
  error?: string;
  orphanHandle?: FixtureIdentity;
}
export const IMAGE: string;
export function validateIdentity(identity: FixtureIdentity): FixtureIdentity;
export function createIdentity(): FixtureIdentity;
export function docker(identity: FixtureIdentity, ...args: string[]): string;
export function inspectOwned(identity: FixtureIdentity): {
  Id: string;
  Name: string;
  Image: string;
  Config: { Labels: Record<string, string> };
};
export function cleanupOwned(identity: FixtureIdentity): CleanupResult;
