-- A daily check-in: the first visit of the day, which keeps a streak going.
ALTER TYPE "ActivityAction" ADD VALUE IF NOT EXISTS 'CHECK_IN';
