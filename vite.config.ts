import { lstatSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import type { ModelConfig, ModelRotation } from './src/types/project.ts';

const modelConfigKeys = new Set(['rotation', 'xRotation', 'zRotation', 'name', 'description', 'specifications']);

function discoverModelPaths(root: string): string[] {
  let rootInfo;
  try {
    rootInfo = lstatSync(root);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return [];
    throw error;
  }

  if (rootInfo.isSymbolicLink()) return [];
  if (!rootInfo.isDirectory()) throw new Error(`Model root is not a directory: ${root}`);

  const paths: string[] = [];
  function visit(directory: string, prefix: string): void {
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      const relativePath = prefix ? `${prefix}/${entry.name}` : entry.name;
      if (entry.isDirectory()) {
        visit(join(directory, entry.name), relativePath);
      } else if (entry.isFile() && entry.name.endsWith('.glb')) {
        paths.push(relativePath);
      }
    }
  }

  visit(root, '');
  return paths.sort();
}

function readRotationAngle(angle: unknown, field: string): number {
  if (typeof angle !== 'number' || !Number.isFinite(angle)) {
    throw new Error(`"${field}" must be a finite number in degrees.`);
  }
  return angle;
}

function parseModelRotation(config: Record<string, unknown>): ModelRotation | undefined {
  const { rotation, xRotation, zRotation } = config;
  if (rotation === undefined) {
    if (xRotation === undefined && zRotation === undefined) return;
    return {
      x: xRotation === undefined ? 0 : readRotationAngle(xRotation, 'xRotation'),
      y: 0,
      z: zRotation === undefined ? 0 : readRotationAngle(zRotation, 'zRotation'),
    };
  }

  if (!rotation || typeof rotation !== 'object' || Array.isArray(rotation)) {
    throw new Error('"rotation" must be an object with x, y, and z angles.');
  }
  const angles = { x: 0, y: 0, z: 0 };
  for (const [axis, angle] of Object.entries(rotation)) {
    if (axis !== 'x' && axis !== 'y' && axis !== 'z') throw new Error(`Unknown rotation axis "${axis}".`);
    angles[axis] = readRotationAngle(angle, `rotation.${axis}`);
  }
  return angles;
}

export function discoverModelConfigs(root: string, paths: readonly string[]) {
  const configs: Record<string, ModelConfig> = {};
  for (const path of paths) {
    const sidecar = join(root, path.replace(/\.glb$/, '.config.json'));
    let text: string;
    try {
      if (!lstatSync(sidecar).isFile()) continue;
      text = readFileSync(sidecar, 'utf8');
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') continue;
      throw error;
    }
    try {
      const value: unknown = JSON.parse(text);
      if (!value || typeof value !== 'object' || Array.isArray(value)) {
        throw new Error('Expected a JSON object.');
      }
      const config = value as Record<string, unknown>;
      const parsed: ModelConfig = {};
      for (const key of Object.keys(config)) {
        if (!modelConfigKeys.has(key)) {
          throw new Error(`Unknown field "${key}".`);
        }
      }
      const rotation = parseModelRotation(config);
      if (rotation) parsed.rotation = rotation;
      for (const key of ['name', 'description'] as const) {
        if (config[key] === undefined) continue;
        if (typeof config[key] !== 'string') throw new Error(`"${key}" must be a string.`);
        const trimmed = config[key].trim();
        if (trimmed) parsed[key] = trimmed;
      }
      if (config.specifications !== undefined) {
        if (!config.specifications || typeof config.specifications !== 'object' || Array.isArray(config.specifications)) {
          throw new Error('"specifications" must be an object.');
        }
        const specs: Record<string, number | string> = {};
        for (const [key, value] of Object.entries(config.specifications)) {
          if (['triangleCount', 'vertexCount', 'materialCount'].includes(key)) {
            if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) {
              throw new Error(`"specifications.${key}" must be a nonnegative safe integer.`);
            }
            specs[key] = value;
          } else if (['textureResolution', 'uvMapping', 'software', 'materialWorkflow', 'targetPlatform'].includes(key)) {
            if (typeof value !== 'string') throw new Error(`"specifications.${key}" must be a string.`);
            if (value.trim()) specs[key] = value.trim();
          } else {
            throw new Error(`Unknown specifications field "${key}".`);
          }
        }
        if (Object.keys(specs).length) parsed.specifications = specs;
      }
      configs[path] = parsed;
    } catch (error) {
      throw new Error(`Invalid model config ${sidecar}: ${(error as Error).message}`);
    }
  }
  return configs;
}

const modelRoot = resolve(import.meta.dirname, 'glb');
const modelPaths = discoverModelPaths(modelRoot);
const modelConfigPaths = new Set(
  modelPaths.map((path) => resolve(modelRoot, path.replace(/\.glb$/, '.config.json')))
);

export default defineConfig({
  publicDir: 'glb',
  define: {
    __MODEL_PATHS__: JSON.stringify(modelPaths),
    __MODEL_CONFIGS__: JSON.stringify(discoverModelConfigs(modelRoot, modelPaths)),
  },
  plugins: [
    react(),
    tailwindcss(),
    {
      name: 'refresh-model-configs',
      apply: 'serve',
      async hotUpdate({ file, server }) {
        if (this.environment.name !== 'client' || !modelConfigPaths.has(resolve(file))) return;
        // Re-evaluate the injected catalog instead of reloading stale define values.
        await server.restart();
        return [];
      },
    },
  ],
  build: {
    chunkSizeWarningLimit: 1000,
  },
});
