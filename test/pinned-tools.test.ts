import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

describe('tools run on developer machines', () => {
  it('every remote package in .mcp.json is pinned to an exact version', () => {
    const servers = (JSON.parse(read('.mcp.json')) as { mcpServers: Record<string, { args: string[] }> }).mcpServers;
    for (const { args } of Object.values(servers)) {
      const spec = args.find(arg => !arg.startsWith('-'));
      expect(spec).toMatch(/@\d+\.\d+\.\d+$/);
    }
  });
});
