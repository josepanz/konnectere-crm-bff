-- Motor de reglas de content: el outbox también transporta eventos de negocio (`emit`). Migración aditiva.
ALTER TYPE "OutboxKind" ADD VALUE IF NOT EXISTS 'EVENT';
