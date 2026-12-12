import { postgresAdapter } from '@payloadcms/db-postgres'
import {
  BoldFeature,
  EXPERIMENTAL_TableFeature,
  IndentFeature,
  ItalicFeature,
  LinkFeature,
  OrderedListFeature,
  UnderlineFeature,
  UnorderedListFeature,
  lexicalEditor,
} from '@payloadcms/richtext-lexical'
import path from 'path'
import { buildConfig } from 'payload'
import { fileURLToPath } from 'url'

import { AvailabilityExceptions } from '@/collections/AvailabilityExceptions'
import { AuditEvents } from '@/collections/AuditEvents'
import { Blacklist } from '@/collections/Blacklist'
import { BookingIntents } from '@/collections/BookingIntents'
import { Categories } from '@/collections/Categories'
import { CatalogImportBatches } from '@/collections/CatalogImportBatches'
import { EmailDeliveryLog } from '@/collections/EmailDeliveryLog'
import { InboxEvent } from '@/collections/InboxEvent'
import { Media } from '@/collections/Media'
import { Pages } from '@/collections/Pages'
import { PaymentEvents } from '@/collections/PaymentEvents'
import { WaitlistEntries } from '@/collections/WaitlistEntries'
import { TelegramOutbox } from '@/collections/TelegramOutbox'
import { TgLink } from '@/collections/TgLink'
import { Resources } from '@/collections/Resources'
import { SlotReservations } from '@/collections/SlotReservations'
import { Users } from '@/collections/Users'
import { WeeklyHours } from '@/collections/WeeklyHours'
import { MembershipPlans } from '@/collections/MembershipPlans'
import { PlanVersions } from '@/collections/PlanVersions'
import { Memberships } from '@/collections/Memberships'
import { CreditLedger } from '@/collections/CreditLedger'
import { ConsentRecords } from '@/collections/ConsentRecords'
import { BookingConsentSnapshots } from '@/collections/BookingConsentSnapshots'
import { ConsentRetentionExemption } from '@/collections/ConsentRetentionExemption'
import { GiftCards } from '@/collections/GiftCards'
import { GiftCardTransactions } from '@/collections/GiftCardTransactions'
import { ReferralCodes } from '@/collections/ReferralCodes'
import { ReferralRedemptions } from '@/collections/ReferralRedemptions'
import { WalletPasses } from '@/collections/WalletPasses'
import { PaymentLinks } from '@/collections/PaymentLinks'
import { Reviews } from '@/collections/Reviews'
import { FeatureSettings } from '@/globals/FeatureSettings'
import { Footer } from '@/globals/Footer'
import { Header } from '@/globals/Header'
import { ShopSettings } from '@/globals/ShopSettings'
import { bookingEmailTask, reminderSweepTask } from '@/jobs/bookingEmail'
import { gdprPurgeTask } from '@/jobs/gdprPurge'
import { holdSweepTask } from '@/jobs/holdSweep'
import { expirySweepTask } from '@/jobs/expirySweep'
import { orderRefundTask } from '@/jobs/orderRefund'
import { intentSweepTask } from '@/jobs/intentSweep'
import { waitlistMatchTask, waitlistSweepTask } from '@/jobs/waitlistJobs'
import { outboxDispatchTask } from '@/jobs/outboxDispatch'
import { aiTriageTask } from '@/jobs/aiTriage'
import { visitCloseSweepTask } from '@/jobs/visitCloseSweep'
import { disputeEvidencePurgeTask } from '@/jobs/disputeEvidencePurge'
import { giftCardExpiryTask } from '@/jobs/giftCardExpiry'
import { rebookSweepTask } from '@/jobs/rebookSweep'
import { reviewRequestSweepTask } from '@/jobs/reviewRequestSweep'
import { catalogImportApplyTask } from '@/jobs/catalogImportApply'
import { plugins } from './plugins'
import { migrations } from '@/migrations'
import { getResilientPg, isUsingEmbeddedPglite } from '@/lib/db/pglitePg'
import { resolvePayloadSecret } from '@/lib/security/payloadSecret'

const filename = fileURLToPath(import.meta.url)
const dirname = path.dirname(filename)

const baseDbAdapter = postgresAdapter({
  pg: getResilientPg() as unknown as Parameters<typeof postgresAdapter>[0]['pg'],
  pool: process.env.SQL_HOST
    ? {
        host: process.env.SQL_HOST,
        user: process.env.SQL_USER,
        password: process.env.SQL_PASSWORD,
        database: process.env.SQL_DB_NAME,
      }
    : {
        connectionString:
          process.env.DATABASE_URL || 'postgres://postgres:postgres@127.0.0.1:5432/undreseller',
      },
  prodMigrations: migrations,
  // Explicit PAYLOAD_PUSH_SCHEMA=false always wins for external Postgres
  // (test/CI contours run against migrated scratch DBs); when embedded PGlite
  // is active (either directly or via runtime fallback), schema push stays enabled.
  push: process.env.PAYLOAD_PUSH_SCHEMA !== 'false',
})

const resilientDbAdapter: typeof baseDbAdapter = {
  ...baseDbAdapter,
  init: (initArgs) => {
    const adapter = baseDbAdapter.init(initArgs)
    let explicitPush = adapter.push
    Object.defineProperty(adapter, 'push', {
      configurable: true,
      enumerable: true,
      get() {
        if (isUsingEmbeddedPglite() && process.env.PAYLOAD_MIGRATING !== 'true') {
          return true
        }
        return explicitPush
      },
      set(val) {
        explicitPush = val
      },
    })
    return adapter
  },
}

export default buildConfig({
  admin: {
    components: {
      // The `BeforeLogin` component renders a message that you see while logging into your admin panel.
      // Feel free to delete this at any time. Simply remove the line below and the import `BeforeLogin` statement on line 15.
      beforeLogin: ['@/components/BeforeLogin#BeforeLogin'],
      // The `BeforeDashboard` component renders the 'welcome' block that you see after logging into your admin panel.
      // Feel free to delete this at any time. Simply remove the line below and the import `BeforeDashboard` statement on line 15.
      beforeDashboard: ['@/components/BeforeDashboard#BeforeDashboard'],
      views: {
        catalogImport: {
          Component: '@/components/admin/catalog/CatalogImportPage#CatalogImportPage',
          path: '/catalog-import',
        },
      },
    },
    user: Users.slug,
  },
  collections: [
    Users,
    Pages,
    Categories,
    Media,
    SlotReservations,
    Resources,
    WeeklyHours,
    AvailabilityExceptions,
    AuditEvents,
    // 003 money-path contours (review F3: explicit registration)
    InboxEvent,
    PaymentEvents,
    EmailDeliveryLog,
    // 004 telegram contours
    TelegramOutbox,
    TgLink,
    Blacklist,
    // 006 waitlist (review F7: registered, slug waitlist-entries)
    WaitlistEntries,
    // 016 memberships (spec 016 FR-1601: matrix plans, write-once versions,
    // append-only ledger, consent records)
    MembershipPlans,
    PlanVersions,
    Memberships,
    CreditLedger,
    ConsentRecords,
    // 007 trust gate (slug booking-intents — F2 naming canon, adminOnly)
    BookingIntents,
    // 018 referral, loyalty, gift cards, evidence, wallet passes, payment links, reviews
    BookingConsentSnapshots,
    ConsentRetentionExemption,
    GiftCards,
    GiftCardTransactions,
    ReferralCodes,
    ReferralRedemptions,
    WalletPasses,
    PaymentLinks,
    Reviews,
    // 019 catalog import & AI agents
    CatalogImportBatches,
  ],
  db: resilientDbAdapter,
  editor: lexicalEditor({
    features: () => {
      return [
        UnderlineFeature(),
        BoldFeature(),
        ItalicFeature(),
        OrderedListFeature(),
        UnorderedListFeature(),
        LinkFeature({
          enabledCollections: ['pages'],
          fields: ({ defaultFields }) => {
            const defaultFieldsWithoutUrl = defaultFields.filter((field) => {
              if ('name' in field && field.name === 'url') return false
              return true
            })

            return [
              ...defaultFieldsWithoutUrl,
              {
                name: 'url',
                type: 'text',
                admin: {
                  condition: ({ linkType }) => linkType !== 'internal',
                },
                label: ({ t }) => t('fields:enterURL'),
                required: true,
              },
            ]
          },
        }),
        IndentFeature(),
        EXPERIMENTAL_TableFeature(),
      ]
    },
  }),
  //email: nodemailerAdapter(),
  endpoints: [],
  globals: [Header, Footer, ShopSettings, FeatureSettings],
  // 008 T841 (SEC-B-03): Disable public GraphQL introspection / playground in production
  graphQL: {
    disable: process.env.NODE_ENV === 'production',
    disablePlaygroundInProduction: true,
  },
  // Payload Jobs (spec 003 research D1, review F1): task declaration alone is
  // NOT enough — the background worker only starts with jobs.autoRun registered.
  jobs: {
    tasks: [
      holdSweepTask,
      bookingEmailTask,
      reminderSweepTask,
      outboxDispatchTask,
      gdprPurgeTask,
      waitlistMatchTask,
      waitlistSweepTask,
      intentSweepTask,
      aiTriageTask,
      expirySweepTask,
      orderRefundTask,
      visitCloseSweepTask,
      disputeEvidencePurgeTask,
      giftCardExpiryTask,
      rebookSweepTask,
      reviewRequestSweepTask,
      catalogImportApplyTask,
    ],
    // 004 review F6: outbox dispatch needs the 30s cadence (default 60s/limit 10
    // would sleep through the queue SLA); limit 25 matches the batch size.
    autoRun: () =>
      isUsingEmbeddedPglite() ? [] : [{ cron: '*/30 * * * * *', queue: 'default', limit: 25 }],
  },
  plugins,
  // Fail-closed in tests (code-review F-03 / access-roles SEC-3); ephemeral
  // per-process random secret in dev/build when PAYLOAD_SECRET is not set yet.
  secret: resolvePayloadSecret(),
  typescript: {
    outputFile: path.resolve(dirname, 'payload-types.ts'),
  },
  // Sharp is now an optional dependency -
  // if you want to resize images, crop, set focal point, etc.
  // make sure to install it and pass it to the config.
  // sharp,
})
