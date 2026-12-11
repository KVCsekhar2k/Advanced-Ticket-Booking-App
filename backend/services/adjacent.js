export function adjacentSeats(seats,count) {
  let run = [];
  for (const seat of seats) {
    if (seat.status !== 'available') {
      run = [];
      continue;
    }
    const last = run.at(-1);
    if (last && (last.row_label !== seat.row_label || last.seat_number + 1 !== seat.seat_number)) run = [];
    run.push(seat);
    if (run.length === count) return run;
  }
  return [];
}
