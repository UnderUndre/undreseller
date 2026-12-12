import { CallToAction } from '@/blocks/CallToAction/config'
import { Content } from '@/blocks/Content/config'
import { MediaBlock } from '@/blocks/MediaBlock/config'
import { slugField } from 'payload'
import { generatePreviewPath } from '@/utilities/generatePreviewPath'
import { adminOnlyFieldAccess } from '@/access/adminOnlyFieldAccess'
import { validateIntakeFormSchema } from '@/lib/booking/intakeValidation'
import { CollectionOverride } from '@payloadcms/plugin-ecommerce/types'
import {
  MetaDescriptionField,
  MetaImageField,
  MetaTitleField,
  OverviewField,
  PreviewField,
} from '@payloadcms/plugin-seo/fields'
import {
  FixedToolbarFeature,
  HeadingFeature,
  HorizontalRuleFeature,
  InlineToolbarFeature,
  lexicalEditor,
} from '@payloadcms/richtext-lexical'
import { DefaultDocumentIDType, Where } from 'payload'

export const ProductsCollection: CollectionOverride = ({ defaultCollection }) => ({
  ...defaultCollection,
  admin: {
    ...defaultCollection?.admin,
    components: {
      ...defaultCollection?.admin?.components,
      edit: {
        ...defaultCollection?.admin?.components?.edit,
        beforeDocumentControls: [
          ...(defaultCollection?.admin?.components?.edit?.beforeDocumentControls ?? []),
          '@/components/admin/catalog/CloneServiceButton#CloneServiceButton',
        ],
      },
    },
    defaultColumns: ['title', 'enableVariants', '_status', 'variants.variants'],
    livePreview: {
      url: ({ data, req }) =>
        generatePreviewPath({
          slug: data?.slug,
          collection: 'products',
          req,
        }),
    },
    preview: (data, { req }) =>
      generatePreviewPath({
        slug: data?.slug as string,
        collection: 'products',
        req,
      }),
    useAsTitle: 'title',
  },
  defaultPopulate: {
    ...defaultCollection?.defaultPopulate,
    title: true,
    slug: true,
    variantOptions: true,
    variants: true,
    enableVariants: true,
    gallery: true,
    priceInUSD: true,
    inventory: true,
    meta: true,
  },
  fields: [
    { name: 'title', type: 'text', required: true },
    {
      type: 'tabs',
      tabs: [
        {
          fields: [
            {
              name: 'description',
              type: 'richText',
              editor: lexicalEditor({
                features: ({ rootFeatures }) => {
                  return [
                    ...rootFeatures,
                    HeadingFeature({ enabledHeadingSizes: ['h1', 'h2', 'h3', 'h4'] }),
                    FixedToolbarFeature(),
                    InlineToolbarFeature(),
                    HorizontalRuleFeature(),
                  ]
                },
              }),
              label: false,
              required: false,
            },
            {
              name: 'gallery',
              type: 'array',
              minRows: 0, // bookable services need no imagery (spec 002-booking-domain)
              fields: [
                {
                  name: 'image',
                  type: 'upload',
                  relationTo: 'media',
                  required: true,
                },
                {
                  name: 'variantOption',
                  type: 'relationship',
                  relationTo: 'variantOptions',
                  admin: {
                    condition: (data) => {
                      return data?.enableVariants === true && data?.variantTypes?.length > 0
                    },
                  },
                  filterOptions: ({ data }) => {
                    if (data?.enableVariants && data?.variantTypes?.length) {
                      const variantTypeIDs = data.variantTypes.map((item: any) => {
                        if (typeof item === 'object' && item?.id) {
                          return item.id
                        }
                        return item
                      }) as DefaultDocumentIDType[]

                      if (variantTypeIDs.length === 0)
                        return {
                          variantType: {
                            in: [],
                          },
                        }

                      const query: Where = {
                        variantType: {
                          in: variantTypeIDs,
                        },
                      }

                      return query
                    }

                    return {
                      variantType: {
                        in: [],
                      },
                    }
                  },
                },
              ],
            },

            {
              name: 'layout',
              type: 'blocks',
              blocks: [CallToAction, Content, MediaBlock],
            },
          ],
          label: 'Content',
        },
        {
          fields: [
            ...defaultCollection.fields,
            {
              name: 'relatedProducts',
              type: 'relationship',
              filterOptions: ({ id }) => {
                if (id) {
                  return {
                    id: {
                      not_in: [id],
                    },
                  }
                }

                // ID comes back as undefined during seeding so we need to handle that case
                return {
                  id: {
                    exists: true,
                  },
                }
              },
              hasMany: true,
              relationTo: 'products',
            },
          ],
          label: 'Product Details',
        },
        {
          label: 'Booking',
          fields: [
            {
              name: 'bookable',
              type: 'checkbox',
              defaultValue: false,
              admin: { description: 'Bookable as an appointment service (spec 002-booking-domain)' },
            },
            {
              name: 'addOn',
              type: 'checkbox',
              defaultValue: false,
              admin: {
                condition: ({ bookable }) => bookable === true,
                description:
                  'Add-on service (spec 014 FR-1401): can join a composite basket; durationMin may be 0 (included in the primary slot)',
              },
            },
            {
              name: 'durationMin',
              type: 'number',
              // 014 T1402 (fix AG-F1.2): the HTML min drops to 0 so an add-on with
              // durationMin = 0 can be saved from the Admin UI; the business
              // boundary (≥ 5 for primary services, ≥ 0 for add-ons) lives in
              // `validate` below.
              min: 0,
              admin: {
                condition: ({ bookable }) => bookable === true,
                description: 'Service duration in minutes (required when bookable; 0 allowed for add-ons)',
              },
              validate: (value: unknown, options: { data?: Record<string, unknown> | null }) => {
                if (!options.data?.bookable) return true
                const isAddOn = (options.data as { addOn?: boolean }).addOn === true
                if (isAddOn) {
                  return (
                    (typeof value === 'number' && value >= 0) ||
                    'durationMin must be a number >= 0 for add-on services'
                  )
                }
                return (
                  (typeof value === 'number' && value >= 5) ||
                  'durationMin >= 5 is required for bookable services'
                )
              },
            },
            {
              name: 'bufferBeforeMin',
              type: 'number',
              defaultValue: 0,
              min: 0,
              admin: { condition: ({ bookable }) => bookable === true },
            },
            {
              name: 'bufferAfterMin',
              type: 'number',
              defaultValue: 0,
              min: 0,
              admin: { condition: ({ bookable }) => bookable === true },
            },
            {
              name: 'outCallEnabled',
              type: 'checkbox',
              defaultValue: false,
              admin: {
                condition: ({ bookable }) => bookable === true,
                description: 'Allows OUT_CALL bookings that require OPERATOR approval (FSM PENDING_APPROVAL)',
              },
            },
            {
              name: 'paymentMode',
              type: 'select',
              defaultValue: 'NONE',
              options: [
                { label: 'No prepayment (pay on site)', value: 'NONE' },
                { label: 'Full prepayment (Stripe)', value: 'FULL_PREPAYMENT' },
                { label: 'Deposit to hold (Stripe)', value: 'DEPOSIT' },
              ],
              admin: {
                condition: ({ bookable }) => bookable === true,
                description:
                  'Deposit policy (spec 003 FR-301, spec 012). Read strictly server-side in bookingService — client input is never accepted.',
              },
            },
            {
              name: 'depositAmount',
              type: 'number',
              min: 0,
              admin: {
                condition: ({ bookable, paymentMode }) => bookable === true && paymentMode === 'DEPOSIT',
                description: 'Deposit required to hold the booking in USD. Must be <= priceInUSD (spec 012 FR-1201).',
              },
              validate: (value: unknown, options: { data?: Record<string, unknown> | null }) => {
                if (options.data?.paymentMode !== 'DEPOSIT') return true
                // 014 T1402 (fix AG-F4.2): a FREE add-on (priceInUSD 0) may carry
                // depositAmount 0 while the basket is in DEPOSIT mode — it is
                // paymentMode-neutral and contributes nothing to the intent.
                const d = options.data as { addOn?: boolean; priceInUSD?: number }
                if (d?.addOn === true && (d?.priceInUSD ?? 0) === 0 && (typeof value === 'number' ? value : 0) === 0) {
                  return true
                }
                if (typeof value !== 'number' || value <= 0) {
                  return 'depositAmount must be greater than 0'
                }
                const price = options.data?.priceInUSD
                if (typeof price === 'number' && price > 0 && value > price) {
                  return 'depositAmount cannot exceed priceInUSD'
                }
                return true
              },
            },
            {
              name: 'cancellationCutoffHours',
              type: 'number',
              defaultValue: 3,
              min: 0,
              max: 168,
              admin: {
                condition: ({ bookable }) => bookable === true,
                description:
                  'Free-cancellation boundary in hours before start; strictly exclusive: now < start - cutoff auto-refunds (spec 003 FR-304)',
              },
            },
            {
              name: 'rebookIntervalDays',
              type: 'number',
              min: 0,
              max: 365,
              admin: {
                condition: ({ bookable }) => bookable === true,
                description:
                  'Days after Completed Visit to send rebooking prompt (null or 0 = disabled; spec 018 FR-018-05)',
              },
            },
            {
              name: 'intakeFormSchema',
              type: 'json',
              access: {
                create: adminOnlyFieldAccess,
                update: adminOnlyFieldAccess,
              },
              validate: validateIntakeFormSchema,
              admin: {
                condition: ({ bookable }) => bookable === true,
                description:
                  'OWNER-only intake form JSON field list (max 20 fields, types: text|textarea|select|checkbox|number|date; spec 018 FR-018-12)',
              },
            },
            {
              name: 'reviewsEnabled',
              type: 'checkbox',
              defaultValue: false,
              admin: {
                condition: ({ bookable }) => bookable === true,
                description: 'Enable post-visit verified reviews for this service (spec 018 FR-018-17)',
              },
            },
          ],
        },
        {
          name: 'meta',
          label: 'SEO',
          fields: [
            OverviewField({
              titlePath: 'meta.title',
              descriptionPath: 'meta.description',
              imagePath: 'meta.image',
            }),
            MetaTitleField({
              hasGenerateFn: true,
            }),
            MetaImageField({
              relationTo: 'media',
            }),

            MetaDescriptionField({}),
            PreviewField({
              // if the `generateUrl` function is configured
              hasGenerateFn: true,

              // field paths to match the target field for data
              titlePath: 'meta.title',
              descriptionPath: 'meta.description',
            }),
          ],
        },
      ],
    },
    {
      name: 'categories',
      type: 'relationship',
      admin: {
        position: 'sidebar',
        sortOptions: 'title',
      },
      hasMany: true,
      relationTo: 'categories',
    },
    slugField(),
  ],
})
