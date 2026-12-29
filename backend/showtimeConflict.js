function driverCause(error) {
  return error.meta?.driverAdapterError?.cause ?? error.cause;
}

function isScheduleWriteConflict(error) {
  return error.code === "P2034" || driverCause(error)?.kind === "TransactionWriteConflict";
}

function scheduleConflict(error) {
  return ["P2002", "P2004"].includes(error.code) ||
    isScheduleWriteConflict(error) || driverCause(error)?.originalCode === "23P01";
}

module.exports = { scheduleConflict, isScheduleWriteConflict };
