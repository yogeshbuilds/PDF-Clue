#!/usr/bin/env node
import { realpathSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { Command } from 'commander';
import { handleInspectCommand, type InspectCommandOptions } from './commands.js';

export function createProgram(): Command {
  const program = new Command();

  program
    .name('pdf-clue')
    .description(
      'Inspect password-protected PDFs, validate password clues, estimate search space, and manage bounded recovery sessions.',
    )
    .version('0.1.0');

  program
    .command('inspect')
    .description('Inspect a local PDF file for validity, metadata, and encryption status')
    .argument('<file>', 'Path to the local PDF file')
    .option('--json', 'Output inspection report as JSON', false)
    .action(async (file: string, options: InspectCommandOptions) => {
      const exitCode = await handleInspectCommand(file, options);
      if (exitCode !== 0) {
        process.exitCode = exitCode;
      }
    });

  return program;
}

const isEntrypoint = (() => {
  if (!process.argv[1]) {
    return false;
  }
  try {
    return import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href;
  } catch {
    return false;
  }
})();

if (isEntrypoint) {
  const program = createProgram();
  await program.parseAsync(process.argv);
}
