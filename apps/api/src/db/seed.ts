import { loadConfig } from '../config.js';
import { createDb } from './client.js';
import { createConcert } from './concert.js';

const db = createDb(loadConfig().DATABASE_URL);

try {
  const existing = await db.selectFrom('events').select('id').limit(1).executeTakeFirst();

  if (existing) {
    process.stdout.write('Events already exist, nothing to seed.\n');
  } else {
    const eventId = await createConcert(db, {
      name: 'Midnight Signal: World Tour',
      venue: 'Harbour Arena, London',
      startsAt: new Date('2027-06-19T19:30:00Z'),
      quantities: { VIP: 50, FRONT_ROW: 100, GA: 1000 },
    });
    process.stdout.write(`Seeded event ${eventId}.\n`);
  }
} finally {
  await db.destroy();
}
