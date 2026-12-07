import {
  sqliteTable,
  text,
  integer,
  real,
  index,
  uniqueIndex,
  primaryKey,
} from "drizzle-orm/sqlite-core";
import { relations } from "drizzle-orm";

export type UserRole = "admin" | "operator" | "viewer" | "super_admin";
export type CompanyMemberRole = "owner" | "admin" | "member";
export type TeamMemberRole = "admin" | "operator" | "viewer" | "custom";
export type MembershipStatus = "active" | "invited" | "suspended";
export type TeamItemCustomFieldSchemaEntry = {
  key: string;
  label: string;
  active: boolean;
};
export type ItemCustomFields = Record<string, string>;

// Users table - without Devise, using bcrypt for password hashing
export const users = sqliteTable(
  "users",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    email: text("email").notNull().unique(),
    phone: text("phone"),
    passwordHash: text("password_hash").notNull(),
    role: text("role").$type<UserRole>().notNull().default("admin"),
    resetPasswordToken: text("reset_password_token"),
    resetPasswordSentAt: integer("reset_password_sent_at", {
      mode: "timestamp",
    }),
    rememberCreatedAt: integer("remember_created_at", { mode: "timestamp" }),
    createdAt: integer("created_at", { mode: "timestamp" })
      .notNull()
      .$defaultFn(() => new Date()),
    updatedAt: integer("updated_at", { mode: "timestamp" })
      .notNull()
      .$defaultFn(() => new Date()),
  },
  (table) => ({
    emailIdx: uniqueIndex("index_users_on_email").on(table.email),
    resetPasswordTokenIdx: uniqueIndex(
      "index_users_on_reset_password_token"
    ).on(table.resetPasswordToken),
  })
);

// Companies table
export const companies = sqliteTable(
  "companies",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    name: text("name").notNull(),
    slug: text("slug").notNull().unique(),
    createdAt: integer("created_at", { mode: "timestamp" })
      .notNull()
      .$defaultFn(() => new Date()),
    updatedAt: integer("updated_at", { mode: "timestamp" })
      .notNull()
      .$defaultFn(() => new Date()),
  },
  (table) => ({
    slugIdx: uniqueIndex("index_companies_on_slug").on(table.slug),
  })
);

// Teams table
export const teams = sqliteTable(
  "teams",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    name: text("name").notNull(),
    notes: text("notes"),
    userId: integer("user_id")
      .notNull()
      .references(() => users.id),
    companyId: integer("company_id").references(() => companies.id),
    stripeCustomerId: text("stripe_customer_id"),
    stripeSubscriptionId: text("stripe_subscription_id"),
    stripeSubscriptionStatus: text("stripe_subscription_status"),
    stripePriceId: text("stripe_price_id"),
    stripeCurrentPeriodEnd: integer("stripe_current_period_end", {
      mode: "timestamp",
    }),
    manualTrialEndsAt: integer("manual_trial_ends_at", { mode: "timestamp" }),
    manualTrialGrantsCount: integer("manual_trial_grants_count")
      .notNull()
      .default(0),
    manualTrialLastGrantedAt: integer("manual_trial_last_granted_at", {
      mode: "timestamp",
    }),
    labelCompanyInfo: text("label_company_info"),
    labelLogoUrl: text("label_logo_url"),
    itemCustomFieldSchema: text("item_custom_field_schema", { mode: "json" })
      .$type<TeamItemCustomFieldSchemaEntry[] | null>()
      .default(null),
    createdAt: integer("created_at", { mode: "timestamp" })
      .notNull()
      .$defaultFn(() => new Date()),
    updatedAt: integer("updated_at", { mode: "timestamp" })
      .notNull()
      .$defaultFn(() => new Date()),
  },
  (table) => ({
    userIdIdx: index("index_teams_on_user_id").on(table.userId),
    companyIdIdx: index("index_teams_on_company_id").on(table.companyId),
    stripeCustomerIdIdx: uniqueIndex("index_teams_on_stripe_customer_id").on(
      table.stripeCustomerId
    ),
    stripeSubscriptionIdIdx: uniqueIndex(
      "index_teams_on_stripe_subscription_id"
    ).on(table.stripeSubscriptionId),
  })
);

// Company members table
export const companyMembers = sqliteTable(
  "company_members",
  {
    companyId: integer("company_id")
      .notNull()
      .references(() => companies.id),
    userId: integer("user_id")
      .notNull()
      .references(() => users.id),
    role: text("role").$type<CompanyMemberRole>().notNull().default("member"),
    status: text("status")
      .$type<MembershipStatus>()
      .notNull()
      .default("active"),
    createdAt: integer("created_at", { mode: "timestamp" })
      .notNull()
      .$defaultFn(() => new Date()),
    updatedAt: integer("updated_at", { mode: "timestamp" })
      .notNull()
      .$defaultFn(() => new Date()),
  },
  (table) => ({
    companyUserPk: primaryKey({ columns: [table.companyId, table.userId] }),
    companyIdIdx: index("index_company_members_on_company_id").on(
      table.companyId
    ),
    userIdIdx: index("index_company_members_on_user_id").on(table.userId),
  })
);

export const companyRoles = sqliteTable(
  "company_roles",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    companyId: integer("company_id")
      .notNull()
      .references(() => companies.id),
    name: text("name").notNull(),
    permissionsJson: text("permissions_json").notNull(),
    qrOnly: integer("qr_only", { mode: "boolean" }).notNull().default(false),
    createdAt: integer("created_at", { mode: "timestamp" })
      .notNull()
      .$defaultFn(() => new Date()),
    updatedAt: integer("updated_at", { mode: "timestamp" })
      .notNull()
      .$defaultFn(() => new Date()),
  },
  (table) => ({
    companyNameIdx: uniqueIndex("index_company_roles_on_company_id_and_name").on(
      table.companyId,
      table.name
    ),
    companyIdIdx: index("index_company_roles_on_company_id").on(table.companyId),
  })
);

// Team members table
export const teamMembers = sqliteTable(
  "team_members",
  {
    teamId: integer("team_id")
      .notNull()
      .references(() => teams.id),
    userId: integer("user_id")
      .notNull()
      .references(() => users.id),
    role: text("role").$type<TeamMemberRole>().notNull().default("viewer"),
    status: text("status")
      .$type<MembershipStatus>()
      .notNull()
      .default("active"),
    customRoleId: integer("custom_role_id").references(() => companyRoles.id),
    permissionOverridesJson: text("permission_overrides_json"),
    createdAt: integer("created_at", { mode: "timestamp" })
      .notNull()
      .$defaultFn(() => new Date()),
    updatedAt: integer("updated_at", { mode: "timestamp" })
      .notNull()
      .$defaultFn(() => new Date()),
  },
  (table) => ({
    teamUserPk: primaryKey({ columns: [table.teamId, table.userId] }),
    teamIdIdx: index("index_team_members_on_team_id").on(table.teamId),
    userIdIdx: index("index_team_members_on_user_id").on(table.userId),
  })
);

export const superAdminUsers = sqliteTable(
  "super_admin_users",
  {
    userId: integer("user_id")
      .primaryKey()
      .references(() => users.id),
    createdAt: integer("created_at", { mode: "timestamp" })
      .notNull()
      .$defaultFn(() => new Date()),
    updatedAt: integer("updated_at", { mode: "timestamp" })
      .notNull()
      .$defaultFn(() => new Date()),
  },
  (table) => ({
    userIdIdx: uniqueIndex("index_super_admin_users_on_user_id").on(
      table.userId
    ),
  })
);

// Locations table
export const locations = sqliteTable(
  "locations",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    name: text("name").notNull(),
    description: text("description"),
    teamId: integer("team_id")
      .notNull()
      .references(() => teams.id),
    createdAt: integer("created_at", { mode: "timestamp" })
      .notNull()
      .$defaultFn(() => new Date()),
    updatedAt: integer("updated_at", { mode: "timestamp" })
      .notNull()
      .$defaultFn(() => new Date()),
  },
  (table) => ({
    teamIdIdx: index("index_locations_on_team_id").on(table.teamId),
    teamIdNameIdx: uniqueIndex("index_locations_on_team_id_and_name").on(
      table.teamId,
      table.name
    ),
  })
);

// Items table
export const items = sqliteTable(
  "items",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    name: text("name"),
    sku: text("sku"),
    barcode: text("barcode"),
    cost: real("cost"), // decimal(10, 2) -> real in SQLite
    price: real("price"), // decimal(10, 2) -> real in SQLite
    itemType: text("item_type"),
    brand: text("brand"),
    photoData: text("photo_data"),
    initialQuantity: integer("initial_quantity").default(0),
    currentStock: real("current_stock").default(0.0), // decimal(10, 2) -> real
    minimumStock: real("minimum_stock").default(0.0), // decimal(10, 2) -> real
    maximumStock: real("maximum_stock"),
    customFields: text("custom_fields", { mode: "json" })
      .$type<ItemCustomFields | null>()
      .default(null),
    teamId: integer("team_id")
      .notNull()
      .references(() => teams.id),
    locationId: integer("location_id").references(() => locations.id),
    createdAt: integer("created_at", { mode: "timestamp" })
      .notNull()
      .$defaultFn(() => new Date()),
    updatedAt: integer("updated_at", { mode: "timestamp" })
      .notNull()
      .$defaultFn(() => new Date()),
  },
  (table) => ({
    skuIdx: index("index_items_on_sku").on(table.sku),
    barcodeIdx: index("index_items_on_barcode").on(table.barcode),
    teamIdIdx: index("index_items_on_team_id").on(table.teamId),
    locationIdIdx: index("index_items_on_location_id").on(table.locationId),
  })
);

// Per-bin quantity. items.currentStock / locationId stay as a cached SUM / tag.
export const itemStocks = sqliteTable(
  "item_stocks",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    itemId: integer("item_id")
      .notNull()
      .references(() => items.id),
    locationId: integer("location_id")
      .notNull()
      .references(() => locations.id),
    quantity: real("quantity").notNull().default(0.0),
    createdAt: integer("created_at", { mode: "timestamp" })
      .notNull()
      .$defaultFn(() => new Date()),
    updatedAt: integer("updated_at", { mode: "timestamp" })
      .notNull()
      .$defaultFn(() => new Date()),
  },
  (table) => ({
    itemLocationIdx: uniqueIndex(
      "index_item_stocks_on_item_id_and_location_id"
    ).on(table.itemId, table.locationId),
    locationIdIdx: index("index_item_stocks_on_location_id").on(
      table.locationId
    ),
  })
);

// Stock Transaction Type enum (as text in SQLite)
export type StockTransactionType =
  "stock_in" | "stock_out" | "adjust" | "move" | "count";
export type StockTransactionDestinationKind = "location" | "team" | "external";
export type ExtensionEventName =
  | "extension_installed"
  | "extension_opened"
  | "login_started"
  | "login_completed"
  | "team_selected"
  | "lookup_used"
  | "item_created"
  | "transaction_created"
  | "open_webapp_clicked"
  | "trial_started";

// Stock Transactions table
export const stockTransactions = sqliteTable(
  "stock_transactions",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    itemId: integer("item_id")
      .notNull()
      .references(() => items.id),
    teamId: integer("team_id")
      .notNull()
      .references(() => teams.id),
    transactionType: text("transaction_type")
      .$type<StockTransactionType>()
      .notNull(),
    quantity: real("quantity").notNull(), // decimal(10, 2) -> real
    notes: text("notes"),
    userId: integer("user_id")
      .notNull()
      .references(() => users.id),
    sourceLocationId: integer("source_location_id").references(
      () => locations.id
    ),
    destinationLocationId: integer("destination_location_id").references(
      () => locations.id
    ),
    destinationKind:
      text("destination_kind").$type<StockTransactionDestinationKind>(),
    destinationLabel: text("destination_label"),
    counterpartyTeamId: integer("counterparty_team_id").references(
      () => teams.id
    ),
    linkedTransactionId: integer("linked_transaction_id"),
    transferGroupId: text("transfer_group_id"),
    createdAt: integer("created_at", { mode: "timestamp" })
      .notNull()
      .$defaultFn(() => new Date()),
    updatedAt: integer("updated_at", { mode: "timestamp" })
      .notNull()
      .$defaultFn(() => new Date()),
  },
  (table) => ({
    itemIdIdx: index("index_stock_transactions_on_item_id").on(table.itemId),
    itemIdCreatedAtIdx: index(
      "index_stock_transactions_on_item_id_and_created_at"
    ).on(table.itemId, table.createdAt),
    teamIdIdx: index("index_stock_transactions_on_team_id").on(table.teamId),
    userIdIdx: index("index_stock_transactions_on_user_id").on(table.userId),
    transactionTypeIdx: index(
      "index_stock_transactions_on_transaction_type"
    ).on(table.transactionType),
    sourceLocationIdIdx: index(
      "index_stock_transactions_on_source_location_id"
    ).on(table.sourceLocationId),
    destinationLocationIdIdx: index(
      "index_stock_transactions_on_destination_location_id"
    ).on(table.destinationLocationId),
    counterpartyTeamIdIdx: index(
      "index_stock_transactions_on_counterparty_team_id"
    ).on(table.counterpartyTeamId),
    transferGroupIdIdx: index(
      "index_stock_transactions_on_transfer_group_id"
    ).on(table.transferGroupId),
  })
);

// API Keys table
export const apiKeys = sqliteTable(
  "api_keys",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    userId: integer("user_id")
      .notNull()
      .references(() => users.id),
    token: text("token").notNull().unique(),
    createdAt: integer("created_at", { mode: "timestamp" })
      .notNull()
      .$defaultFn(() => new Date()),
    updatedAt: integer("updated_at", { mode: "timestamp" })
      .notNull()
      .$defaultFn(() => new Date()),
  },
  (table) => ({
    tokenIdx: uniqueIndex("index_api_keys_on_token").on(table.token),
    userIdIdx: index("index_api_keys_on_user_id").on(table.userId),
  })
);

// Webhooks table
export const webhooks = sqliteTable(
  "webhooks",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    url: text("url"),
    event: text("event"),
    secret: text("secret"),
    teamId: integer("team_id")
      .notNull()
      .references(() => teams.id),
    createdAt: integer("created_at", { mode: "timestamp" })
      .notNull()
      .$defaultFn(() => new Date()),
    updatedAt: integer("updated_at", { mode: "timestamp" })
      .notNull()
      .$defaultFn(() => new Date()),
  },
  (table) => ({
    teamIdIdx: index("index_webhooks_on_team_id").on(table.teamId),
  })
);

export const extensionEvents = sqliteTable(
  "extension_events",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    eventName: text("event_name").$type<ExtensionEventName>().notNull(),
    anonymousId: text("anonymous_id"),
    source: text("source").notNull().default("chrome_extension"),
    userId: integer("user_id").references(() => users.id),
    teamId: integer("team_id").references(() => teams.id),
    metadata: text("metadata", { mode: "json" })
      .$type<Record<string, unknown> | null>()
      .default(null),
    createdAt: integer("created_at", { mode: "timestamp" })
      .notNull()
      .$defaultFn(() => new Date()),
  },
  (table) => ({
    eventNameIdx: index("index_extension_events_on_event_name").on(
      table.eventName
    ),
    anonymousIdIdx: index("index_extension_events_on_anonymous_id").on(
      table.anonymousId
    ),
    userIdIdx: index("index_extension_events_on_user_id").on(table.userId),
    teamIdIdx: index("index_extension_events_on_team_id").on(table.teamId),
    createdAtIdx: index("index_extension_events_on_created_at").on(
      table.createdAt
    ),
  })
);

// Type exports
export type User = typeof users.$inferSelect;
export type NewUser = typeof users.$inferInsert;

export type Company = typeof companies.$inferSelect;
export type NewCompany = typeof companies.$inferInsert;

export type CompanyMember = typeof companyMembers.$inferSelect;
export type NewCompanyMember = typeof companyMembers.$inferInsert;

export type CompanyRole = typeof companyRoles.$inferSelect;
export type NewCompanyRole = typeof companyRoles.$inferInsert;

export type TeamMember = typeof teamMembers.$inferSelect;
export type NewTeamMember = typeof teamMembers.$inferInsert;

export type SuperAdminUser = typeof superAdminUsers.$inferSelect;
export type NewSuperAdminUser = typeof superAdminUsers.$inferInsert;

export type Team = typeof teams.$inferSelect;
export type NewTeam = typeof teams.$inferInsert;

export type Location = typeof locations.$inferSelect;
export type NewLocation = typeof locations.$inferInsert;

export type Item = typeof items.$inferSelect;
export type NewItem = typeof items.$inferInsert;

export type ItemStock = typeof itemStocks.$inferSelect;
export type NewItemStock = typeof itemStocks.$inferInsert;

export type StockTransaction = typeof stockTransactions.$inferSelect;
export type NewStockTransaction = typeof stockTransactions.$inferInsert;

export type ApiKey = typeof apiKeys.$inferSelect;
export type NewApiKey = typeof apiKeys.$inferInsert;

export type Webhook = typeof webhooks.$inferSelect;
export type NewWebhook = typeof webhooks.$inferInsert;

export type ExtensionEvent = typeof extensionEvents.$inferSelect;
export type NewExtensionEvent = typeof extensionEvents.$inferInsert;

// Relations (optional, for easier querying)
export const usersRelations = relations(users, ({ many }) => ({
  teams: many(teams),
  companyMembers: many(companyMembers),
  teamMembers: many(teamMembers),
  stockTransactions: many(stockTransactions),
  apiKeys: many(apiKeys),
}));

export const teamsRelations = relations(teams, ({ one, many }) => ({
  user: one(users, {
    fields: [teams.userId],
    references: [users.id],
  }),
  company: one(companies, {
    fields: [teams.companyId],
    references: [companies.id],
  }),
  teamMembers: many(teamMembers),
  items: many(items),
  locations: many(locations),
  stockTransactions: many(stockTransactions),
  webhooks: many(webhooks),
}));

export const companiesRelations = relations(companies, ({ many }) => ({
  teams: many(teams),
  companyMembers: many(companyMembers),
}));

export const companyMembersRelations = relations(companyMembers, ({ one }) => ({
  company: one(companies, {
    fields: [companyMembers.companyId],
    references: [companies.id],
  }),
  user: one(users, {
    fields: [companyMembers.userId],
    references: [users.id],
  }),
}));

export const teamMembersRelations = relations(teamMembers, ({ one }) => ({
  team: one(teams, {
    fields: [teamMembers.teamId],
    references: [teams.id],
  }),
  user: one(users, {
    fields: [teamMembers.userId],
    references: [users.id],
  }),
}));

export const superAdminUsersRelations = relations(
  superAdminUsers,
  ({ one }) => ({
    user: one(users, {
      fields: [superAdminUsers.userId],
      references: [users.id],
    }),
  })
);

export const locationsRelations = relations(locations, ({ one, many }) => ({
  team: one(teams, {
    fields: [locations.teamId],
    references: [teams.id],
  }),
  items: many(items),
  sourceStockTransactions: many(stockTransactions, {
    relationName: "sourceLocation",
  }),
  destinationStockTransactions: many(stockTransactions, {
    relationName: "destinationLocation",
  }),
}));

export const itemsRelations = relations(items, ({ one, many }) => ({
  team: one(teams, {
    fields: [items.teamId],
    references: [teams.id],
  }),
  location: one(locations, {
    fields: [items.locationId],
    references: [locations.id],
  }),
  stockTransactions: many(stockTransactions),
  itemStocks: many(itemStocks),
}));

export const itemStocksRelations = relations(itemStocks, ({ one }) => ({
  item: one(items, {
    fields: [itemStocks.itemId],
    references: [items.id],
  }),
  location: one(locations, {
    fields: [itemStocks.locationId],
    references: [locations.id],
  }),
}));

export const stockTransactionsRelations = relations(
  stockTransactions,
  ({ one }) => ({
    item: one(items, {
      fields: [stockTransactions.itemId],
      references: [items.id],
    }),
    team: one(teams, {
      fields: [stockTransactions.teamId],
      references: [teams.id],
    }),
    user: one(users, {
      fields: [stockTransactions.userId],
      references: [users.id],
    }),
    sourceLocation: one(locations, {
      fields: [stockTransactions.sourceLocationId],
      references: [locations.id],
      relationName: "sourceLocation",
    }),
    destinationLocation: one(locations, {
      fields: [stockTransactions.destinationLocationId],
      references: [locations.id],
      relationName: "destinationLocation",
    }),
    counterpartyTeam: one(teams, {
      fields: [stockTransactions.counterpartyTeamId],
      references: [teams.id],
      relationName: "counterpartyTeam",
    }),
    linkedTransaction: one(stockTransactions, {
      fields: [stockTransactions.linkedTransactionId],
      references: [stockTransactions.id],
      relationName: "linkedTransaction",
    }),
  })
);

export const apiKeysRelations = relations(apiKeys, ({ one }) => ({
  user: one(users, {
    fields: [apiKeys.userId],
    references: [users.id],
  }),
}));

export const extensionEventsRelations = relations(
  extensionEvents,
  ({ one }) => ({
    user: one(users, {
      fields: [extensionEvents.userId],
      references: [users.id],
    }),
    team: one(teams, {
      fields: [extensionEvents.teamId],
      references: [teams.id],
    }),
  })
);

export const webhooksRelations = relations(webhooks, ({ one }) => ({
  team: one(teams, {
    fields: [webhooks.teamId],
    references: [teams.id],
  }),
}));
