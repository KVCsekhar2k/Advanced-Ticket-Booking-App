import assert from 'node:assert/strict';
import { test } from 'node:test';
import { adjacentSeats } from '../backend/services/adjacent.js';

const seat = (row_label,seat_number,status = 'available') => ({row_label,seat_number,status});
test('selects consecutive available seats within a row',() => {
  const seats = [seat('A',1),seat('A',2,'locked'),seat('A',3),seat('B',1),seat('B',2)];
  assert.deepEqual(adjacentSeats(seats,2),seats.slice(3));
});
test('skips gaps and booked seats',() => {
  assert.deepEqual(adjacentSeats([seat('A',1),seat('A',3),seat('A',4,'booked')],2),[]);
});
