import { contextProblems } from './contextProblems';
import type { ContextCatalogue } from './context';
import en from './en.json';
import context from './context.json';

const problems = contextProblems(context as ContextCatalogue, en as Record<string, string>);
for (const p of problems) console.error(`context.json: ${p}`);
if (problems.length > 0) process.exit(1);
console.log('context.json: every note matches a key and its placeholders');
