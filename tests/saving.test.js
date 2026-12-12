import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

// Direct SQL tests run without the safeupdate guard used by the Data API.
test('Saving and finalising restrict the update to the locked plan and version', async () => {
 const sql = await readFile(new URL('../supabase/planner-history.sql',import.meta.url),'utf8');
 const updates = sql.match(/update\s+dinner_private\.plan\b[^;]+;/gi);
 assert.ok(updates?.length);
 for (const update of updates) {
  assert.match(update,/where\s+p\.id\s*=\s*current_plan\.id\s+and\s+p\.version\s*=\s*current_plan\.version/i);
 }
});
