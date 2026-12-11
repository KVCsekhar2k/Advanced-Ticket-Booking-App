import { db, transaction } from '../backend/repositories/db.js';
import { createSchedule } from '../backend/repositories/admin.js';
import { config } from '../backend/config.js';

const examples = [
  ['movies','Monsoon Matinee','An original Telugu drama about two families coming home before the monsoon.'],
  ['events','Hyderabad After Hours','A programme of stand-up, spoken word and stories from around the city.'],
  ['concerts','Deccan Sessions','An evening of live percussion, contemporary Telugu music and independent artists.']
];
try {
  if (config.NODE_ENV === 'production') throw new Error('Demo data is available only in development and test');
  await transaction(async q => {
    const [existing] = await q("SELECT id FROM venues WHERE name='SeatBooking Demo Hall'");
    if (existing) return;
    const {insertId:venue} = await q('INSERT INTO venues(name,city,address) VALUES (?,?,?)',
      ['SeatBooking Demo Hall','Hyderabad','Demo venue']);
    const {insertId:hall} = await q('INSERT INTO halls(venue_id,name) VALUES (?,?)',[venue,'Main auditorium']);
    for (const row of ['A','B','C','D','E','F']) {
      for (let seat = 1; seat <= 12; seat++) {
        await q('INSERT INTO seats(hall_id,row_label,seat_number) VALUES (?,?,?)',[hall,row,seat]);
      }
    }
    for (const [index,[category,title,description]] of examples.entries()) {
      const {insertId:listingId} = await q('INSERT INTO listings(category,title,description) VALUES (?,?,?)',
        [category,title,description]);
      const startsAt = new Date(Date.now()+(index+2)*86400000).toISOString().slice(0,23).replace('T',' ');
      const endsAt = new Date(Date.parse(startsAt.replace(' ','T')+'Z')+7200000).toISOString().slice(0,23).replace('T',' ');
      await createSchedule(q,{listingId,hallId:hall,startsAt,endsAt,price:35000+index*10000});
    }
  });
  console.log('Demo catalog ready.');
} finally {
  await db.end();
}
