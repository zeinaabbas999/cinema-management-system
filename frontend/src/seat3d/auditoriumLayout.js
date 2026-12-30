// Keep the same seat columns and aisle in every row, including rows with missing seats.
export function createSeatGrid(seats) {
  const columns = [...new Set(seats.map(seat => seat.seatNumber))].sort((a,b) => a-b);
  const aisleAfter = columns.length > 1 ? Math.ceil(columns.length/2) : null;
  const byRow = new Map();
  for (const seat of seats) {
    if (!byRow.has(seat.rowLabel)) byRow.set(seat.rowLabel,new Map());
    byRow.get(seat.rowLabel).set(seat.seatNumber,seat);
  }
  const rows = Array.from(byRow,([rowLabel,byNumber]) => ({
    rowLabel,
    cells: columns.flatMap((seatNumber,column) => [
      ...(column === aisleAfter ? [{kind:"aisle",key:"aisle"}] : []),
      {kind:"seat",key:seatNumber,column,seat:byNumber.get(seatNumber)},
    ]),
  }));
  return {columns,rows,aisleAfter};
}

// The hall records contain row/seat numbers but no surveyed physical dimensions.
// Size the illustrative room, screen and front clearance from the seating capacity.
export function createAuditoriumLayout(seats) {
  const grid = createSeatGrid(seats);
  const seatPitch = .64, rowPitch = 1.08, rowRise = .20;
  const aisleWidth = grid.aisleAfter === null ? 0 : 1.25;
  const blockSize = Math.max(grid.aisleAfter ?? 1,grid.columns.length-(grid.aisleAfter ?? 1));
  const width = Math.max(6,2*blockSize*seatPitch+aisleWidth+2.65);
  const screenWidth = Math.max(4,width*.78);
  const screenHeight = screenWidth/2.35;
  const screenY = screenHeight/2+1.05;
  // Even the front row should encompass the screen in a natural wide viewing angle.
  const frontClearance = Math.max(3.6,screenWidth*.48);
  const depth = frontClearance+grid.rows.length*rowPitch+2.9;
  const screenZ = -depth/2+.55;
  const firstRowZ = screenZ+frontClearance;
  const positions = grid.rows.flatMap(({cells},rowIndex) => cells.filter(cell => cell.seat).map(({seat,column}) => {
    const x = grid.aisleAfter === null ? 0 : column < grid.aisleAfter
      ? -(grid.aisleAfter-column-.5)*seatPitch-aisleWidth/2
      : (column-grid.aisleAfter+.5)*seatPitch+aisleWidth/2;
    return {seat,x,y:rowIndex*rowRise,z:firstRowZ+rowIndex*rowPitch};
  }));

  return {
    positions,rows:grid.rows.map(row => row.rowLabel),width,depth,screenZ,screenWidth,screenHeight,
    screenY,firstRowZ,frontClearance,rowPitch,rowRise,aisleWidth,
  };
}

export function seatLabel(seat) {
  return seat.rowLabel + seat.seatNumber;
}

export function seatState(seat, selectedIds) {
  if (!seat.available) return "unavailable";
  return selectedIds.includes(seat.id) ? "selected" : "available";
}
