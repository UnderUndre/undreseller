import * as migration_20261107_003147_booking_gist from './20261107_003147_booking_gist';
import * as migration_20261112_000001_order_enum_values from './20261112_000001_order_enum_values';
import * as migration_20261112_000002_complete_domain_schema from './20261112_000002_complete_domain_schema';
import * as migration_20261113_000001_deposit_payment_mode from './20261113_000001_deposit_payment_mode';
import * as migration_20261118_000001_local_ai_triage from './20261118_000001_local_ai_triage';
import * as migration_20261118_000002_composite_booking from './20261118_000002_composite_booking';
import * as migration_20261122_000002_memberships_schema from './20261122_000002_memberships_schema';
import * as migration_20261122_000003_memberships from './20261122_000003_memberships';
import * as migration_20261209_000001_018_expand from './20261209_000001_018_expand';
import * as migration_20261212_000001_019_catalog_import_expand from './20261212_000001_019_catalog_import_expand';

export const migrations = [
  {
    up: migration_20261107_003147_booking_gist.up,
    down: migration_20261107_003147_booking_gist.down,
    name: '20261107_003147_booking_gist',
  },
  {
    up: migration_20261112_000001_order_enum_values.up,
    down: migration_20261112_000001_order_enum_values.down,
    name: '20261112_000001_order_enum_values',
  },
  {
    up: migration_20261112_000002_complete_domain_schema.up,
    down: migration_20261112_000002_complete_domain_schema.down,
    name: '20261112_000002_complete_domain_schema',
  },
  {
    up: migration_20261113_000001_deposit_payment_mode.up,
    down: migration_20261113_000001_deposit_payment_mode.down,
    name: '20261113_000001_deposit_payment_mode',
  },
  {
    up: migration_20261118_000001_local_ai_triage.up,
    down: migration_20261118_000001_local_ai_triage.down,
    name: '20261118_000001_local_ai_triage',
  },
  {
    up: migration_20261118_000002_composite_booking.up,
    down: migration_20261118_000002_composite_booking.down,
    name: '20261118_000002_composite_booking',
  },
  {
    up: migration_20261122_000002_memberships_schema.up,
    down: migration_20261122_000002_memberships_schema.down,
    name: '20261122_000002_memberships_schema',
  },
  {
    up: migration_20261122_000003_memberships.up,
    down: migration_20261122_000003_memberships.down,
    name: '20261122_000003_memberships',
  },
  {
    up: migration_20261209_000001_018_expand.up,
    down: migration_20261209_000001_018_expand.down,
    name: '20261209_000001_018_expand',
  },
  {
    up: migration_20261212_000001_019_catalog_import_expand.up,
    down: migration_20261212_000001_019_catalog_import_expand.down,
    name: '20261212_000001_019_catalog_import_expand',
  },
];
