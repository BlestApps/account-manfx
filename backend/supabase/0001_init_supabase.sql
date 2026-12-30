-- Account Manager MAM — Supabase PostgreSQL Initial Schema (24 tables)
-- Generated from backend/prisma/schema.prisma
-- Safe to re-run at any time: strictly additive (IF NOT EXISTS), preserves all existing data.

-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateTable
CREATE TABLE IF NOT EXISTS "platform_secrets" (
    "secret_name" TEXT NOT NULL,
    "secret_value" TEXT NOT NULL,
    "created_at" TEXT NOT NULL DEFAULT '',

    CONSTRAINT "platform_secrets_pkey" PRIMARY KEY ("secret_name")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "app_migrations" (
    "key" TEXT NOT NULL,
    "applied_at" TEXT NOT NULL DEFAULT '',

    CONSTRAINT "app_migrations_pkey" PRIMARY KEY ("key")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "sync_tombstones" (
    "id" SERIAL NOT NULL,
    "table_name" TEXT NOT NULL,
    "sync_uid" TEXT NOT NULL,
    "deleted_at" TEXT NOT NULL,

    CONSTRAINT "sync_tombstones_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "users" (
    "id" SERIAL NOT NULL,
    "matricule" TEXT,
    "name" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "phone" TEXT NOT NULL DEFAULT '',
    "password_hash" TEXT NOT NULL,
    "role" TEXT NOT NULL,
    "active" INTEGER NOT NULL DEFAULT 1,
    "sync_uid" TEXT NOT NULL DEFAULT '',
    "created_at" TEXT NOT NULL DEFAULT '',
    "updated_at" TEXT NOT NULL DEFAULT '',

    CONSTRAINT "users_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "sessions" (
    "token_hash" TEXT NOT NULL,
    "user_id" INTEGER NOT NULL,
    "expires_at" TEXT NOT NULL,
    "created_at" TEXT NOT NULL DEFAULT '',

    CONSTRAINT "sessions_pkey" PRIMARY KEY ("token_hash")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "subscription_profiles" (
    "id" SERIAL NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT NOT NULL DEFAULT '',
    "max_master_accounts" INTEGER NOT NULL DEFAULT 1,
    "max_client_accounts" INTEGER NOT NULL DEFAULT 5,
    "duration_days" INTEGER NOT NULL DEFAULT 30,
    "price" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "currency" TEXT NOT NULL DEFAULT 'USD',
    "active" INTEGER NOT NULL DEFAULT 1,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "sync_uid" TEXT NOT NULL DEFAULT '',
    "created_at" TEXT NOT NULL DEFAULT '',
    "updated_at" TEXT NOT NULL DEFAULT '',

    CONSTRAINT "subscription_profiles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "platform_settings" (
    "key" TEXT NOT NULL,
    "value" TEXT NOT NULL DEFAULT '',
    "sync_uid" TEXT NOT NULL DEFAULT '',
    "updated_at" TEXT NOT NULL DEFAULT '',

    CONSTRAINT "platform_settings_pkey" PRIMARY KEY ("key")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "payment_methods" (
    "id" SERIAL NOT NULL,
    "type" TEXT NOT NULL,
    "provider_name" TEXT NOT NULL,
    "network_or_chain" TEXT NOT NULL DEFAULT '',
    "account_number" TEXT NOT NULL,
    "account_holder" TEXT NOT NULL DEFAULT '',
    "instructions" TEXT NOT NULL DEFAULT '',
    "active" INTEGER NOT NULL DEFAULT 1,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "sync_uid" TEXT NOT NULL DEFAULT '',
    "created_at" TEXT NOT NULL DEFAULT '',
    "updated_at" TEXT NOT NULL DEFAULT '',

    CONSTRAINT "payment_methods_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "subscriptions" (
    "id" SERIAL NOT NULL,
    "user_id" INTEGER NOT NULL,
    "profile_id" INTEGER,
    "profile_name" TEXT NOT NULL DEFAULT 'Personnalisé',
    "matricule" TEXT NOT NULL,
    "max_master_accounts" INTEGER NOT NULL DEFAULT 1,
    "max_client_accounts" INTEGER NOT NULL DEFAULT 5,
    "duration_days" INTEGER NOT NULL DEFAULT 30,
    "amount" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "currency" TEXT NOT NULL DEFAULT 'USD',
    "payment_method_id" INTEGER,
    "payment_method_type" TEXT NOT NULL DEFAULT 'mobile_money',
    "payment_method" TEXT NOT NULL DEFAULT 'Mobile Money',
    "payment_phone" TEXT NOT NULL DEFAULT '',
    "payment_reference" TEXT NOT NULL DEFAULT '',
    "payment_proof_path" TEXT NOT NULL DEFAULT '',
    "payment_status" TEXT NOT NULL DEFAULT 'pending',
    "validated_by" INTEGER,
    "validated_by_name" TEXT,
    "validated_at" TEXT,
    "subscription_status" TEXT NOT NULL DEFAULT 'pending_payment',
    "starts_at" TEXT,
    "expires_at" TEXT,
    "notes" TEXT NOT NULL DEFAULT '',
    "sync_uid" TEXT NOT NULL DEFAULT '',
    "created_at" TEXT NOT NULL DEFAULT '',
    "updated_at" TEXT NOT NULL DEFAULT '',

    CONSTRAINT "subscriptions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "mt5_accounts" (
    "id" SERIAL NOT NULL,
    "owner_user_id" INTEGER,
    "role" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "login" TEXT NOT NULL,
    "password_enc" TEXT NOT NULL,
    "server" TEXT NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'USD',
    "balance" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "equity" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "margin_free" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "leverage" INTEGER NOT NULL DEFAULT 100,
    "open_positions" INTEGER NOT NULL DEFAULT 0,
    "pending_orders" INTEGER NOT NULL DEFAULT 0,
    "mt5_open" INTEGER NOT NULL DEFAULT 0,
    "balance_synced" INTEGER NOT NULL DEFAULT 0,
    "copy_enabled" INTEGER NOT NULL DEFAULT 1,
    "direct_copy_selected" INTEGER NOT NULL DEFAULT 1,
    "telegram_enabled" INTEGER NOT NULL DEFAULT 1,
    "lot_mode" TEXT NOT NULL DEFAULT 'proportional',
    "lot_value" DOUBLE PRECISION NOT NULL DEFAULT 1.0,
    "max_lot" DOUBLE PRECISION NOT NULL DEFAULT 10.0,
    "risk_basis" TEXT NOT NULL DEFAULT 'equity',
    "investor_risk_level" DOUBLE PRECISION NOT NULL DEFAULT 1.0,
    "last_reconciled_pnl" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "bridge_token_hash" TEXT NOT NULL,
    "bridge_token_prefix" TEXT NOT NULL,
    "bridge_token_enc" TEXT NOT NULL DEFAULT '',
    "bridge_token_validity_mode" TEXT NOT NULL DEFAULT 'unlimited',
    "bridge_token_validity_days" INTEGER,
    "bridge_token_expires_at" TEXT,
    "is_simulated" INTEGER NOT NULL DEFAULT 0,
    "daily_profit_limit_enabled" INTEGER NOT NULL DEFAULT 0,
    "daily_profit_limit_mode" TEXT NOT NULL DEFAULT 'amount',
    "daily_profit_limit_value" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "daily_profit_limit_action" TEXT NOT NULL DEFAULT 'close_and_block',
    "daily_tracking_date" TEXT NOT NULL DEFAULT '',
    "daily_reference_balance" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "daily_limit_locked_date" TEXT NOT NULL DEFAULT '',
    "daily_lock_bypass_date" TEXT NOT NULL DEFAULT '',
    "daily_drawdown_mode" TEXT NOT NULL DEFAULT 'inherit_global',
    "daily_drawdown_enabled" INTEGER NOT NULL DEFAULT 0,
    "daily_drawdown_percent" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "daily_drawdown_action" TEXT NOT NULL DEFAULT 'close_and_block',
    "daily_drawdown_locked_date" TEXT NOT NULL DEFAULT '',
    "daily_drawdown_bypass_date" TEXT NOT NULL DEFAULT '',
    "master_be_enabled" INTEGER NOT NULL DEFAULT 0,
    "master_be_trigger_mode" TEXT NOT NULL DEFAULT 'pips',
    "master_be_trigger_value" DOUBLE PRECISION NOT NULL DEFAULT 20,
    "master_be_offset_pips" DOUBLE PRECISION NOT NULL DEFAULT 2,
    "master_trailing_enabled" INTEGER NOT NULL DEFAULT 0,
    "master_trailing_mode" TEXT NOT NULL DEFAULT 'percent',
    "master_trailing_activation_mode" TEXT NOT NULL DEFAULT 'pips',
    "master_trailing_activation_value" DOUBLE PRECISION NOT NULL DEFAULT 30,
    "master_trailing_value" DOUBLE PRECISION NOT NULL DEFAULT 50,
    "global_fallback_enabled" INTEGER NOT NULL DEFAULT 1,
    "public_ip" TEXT NOT NULL DEFAULT '',
    "public_ip_updated_at" TEXT,
    "local_ip" TEXT NOT NULL DEFAULT '',
    "local_relay_url" TEXT NOT NULL DEFAULT '',
    "sync_route" TEXT NOT NULL DEFAULT 'WAN',
    "last_heartbeat_at" TEXT NOT NULL DEFAULT '',
    "sync_uid" TEXT NOT NULL DEFAULT '',
    "created_at" TEXT NOT NULL DEFAULT '',
    "updated_at" TEXT NOT NULL DEFAULT '',

    CONSTRAINT "mt5_accounts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "signals" (
    "id" SERIAL NOT NULL,
    "owner_user_id" INTEGER,
    "master_account_id" INTEGER NOT NULL,
    "master_ticket" TEXT,
    "telegram_message_id" INTEGER,
    "symbol" TEXT NOT NULL,
    "order_type" TEXT NOT NULL,
    "lot" DOUBLE PRECISION NOT NULL,
    "entry_price" DOUBLE PRECISION NOT NULL,
    "sl" DOUBLE PRECISION,
    "tp1" DOUBLE PRECISION,
    "tp2" DOUBLE PRECISION,
    "tp3" DOUBLE PRECISION,
    "tp_targets_json" TEXT NOT NULL DEFAULT '[]',
    "tp_mode" TEXT NOT NULL DEFAULT 'split_lot',
    "comment" TEXT NOT NULL DEFAULT '',
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "target_account_ids" TEXT NOT NULL DEFAULT '[]',
    "created_by" INTEGER,
    "sync_uid" TEXT NOT NULL DEFAULT '',
    "created_at" TEXT NOT NULL DEFAULT '',
    "updated_at" TEXT NOT NULL DEFAULT '',

    CONSTRAINT "signals_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "trade_executions" (
    "id" SERIAL NOT NULL,
    "signal_id" INTEGER NOT NULL,
    "account_id" INTEGER NOT NULL,
    "ticket" TEXT NOT NULL,
    "symbol" TEXT NOT NULL,
    "order_type" TEXT NOT NULL,
    "lot" DOUBLE PRECISION NOT NULL,
    "entry_price" DOUBLE PRECISION NOT NULL,
    "current_price" DOUBLE PRECISION NOT NULL,
    "sl" DOUBLE PRECISION,
    "tp1" DOUBLE PRECISION,
    "tp2" DOUBLE PRECISION,
    "tp3" DOUBLE PRECISION,
    "tp_targets_json" TEXT NOT NULL DEFAULT '[]',
    "tp_index" INTEGER NOT NULL DEFAULT 1,
    "tp_label" TEXT NOT NULL DEFAULT '',
    "profit" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "commission" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "swap" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "status" TEXT NOT NULL DEFAULT 'OPEN',
    "pending_action" TEXT NOT NULL DEFAULT '',
    "execution_verified" INTEGER NOT NULL DEFAULT 0,
    "last_error" TEXT NOT NULL DEFAULT '',
    "comment" TEXT NOT NULL DEFAULT '',
    "peak_price" DOUBLE PRECISION,
    "peak_profit_pips" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "be_applied" INTEGER NOT NULL DEFAULT 0,
    "trailing_active" INTEGER NOT NULL DEFAULT 0,
    "opened_at" TEXT NOT NULL DEFAULT '',
    "closed_at" TEXT,
    "sync_uid" TEXT NOT NULL DEFAULT '',
    "updated_at" TEXT NOT NULL DEFAULT '',

    CONSTRAINT "trade_executions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "bridge_commands" (
    "id" SERIAL NOT NULL,
    "account_id" INTEGER NOT NULL,
    "signal_id" INTEGER,
    "action" TEXT NOT NULL,
    "payload" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'QUEUED',
    "sync_uid" TEXT NOT NULL DEFAULT '',
    "created_at" TEXT NOT NULL DEFAULT '',
    "updated_at" TEXT NOT NULL DEFAULT '',

    CONSTRAINT "bridge_commands_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "terminal_errors" (
    "id" SERIAL NOT NULL,
    "owner_user_id" INTEGER,
    "account_id" INTEGER NOT NULL,
    "signal_id" INTEGER,
    "code" TEXT NOT NULL,
    "severity" TEXT NOT NULL,
    "message" TEXT NOT NULL,
    "resolved" INTEGER NOT NULL DEFAULT 0,
    "sync_uid" TEXT NOT NULL DEFAULT '',
    "created_at" TEXT NOT NULL DEFAULT '',
    "resolved_at" TEXT,
    "updated_at" TEXT NOT NULL DEFAULT '',

    CONSTRAINT "terminal_errors_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "execution_logs" (
    "id" SERIAL NOT NULL,
    "owner_user_id" INTEGER,
    "level" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "account_id" INTEGER,
    "signal_id" INTEGER,
    "actor" TEXT NOT NULL DEFAULT 'Système',
    "message" TEXT NOT NULL,
    "details" TEXT NOT NULL DEFAULT '',
    "sync_uid" TEXT NOT NULL DEFAULT '',
    "created_at" TEXT NOT NULL DEFAULT '',
    "updated_at" TEXT NOT NULL DEFAULT '',

    CONSTRAINT "execution_logs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "equity_snapshots" (
    "id" SERIAL NOT NULL,
    "owner_user_id" INTEGER,
    "timestamp" TEXT NOT NULL DEFAULT '',
    "total_balance" DOUBLE PRECISION NOT NULL,
    "total_equity" DOUBLE PRECISION NOT NULL,
    "master_equity" DOUBLE PRECISION NOT NULL,
    "realized_pnl" DOUBLE PRECISION NOT NULL,
    "sync_uid" TEXT NOT NULL DEFAULT '',
    "updated_at" TEXT NOT NULL DEFAULT '',

    CONSTRAINT "equity_snapshots_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "telegram_settings" (
    "owner_user_id" INTEGER NOT NULL,
    "telegram_enabled" INTEGER NOT NULL DEFAULT 0,
    "bot_token_enc" TEXT NOT NULL DEFAULT '',
    "bot_token_prefix" TEXT NOT NULL DEFAULT '',
    "bot_username" TEXT NOT NULL DEFAULT '',
    "personal_api_id" INTEGER,
    "personal_api_hash_enc" TEXT NOT NULL DEFAULT '',
    "personal_phone" TEXT NOT NULL DEFAULT '',
    "personal_session_enc" TEXT NOT NULL DEFAULT '',
    "personal_username" TEXT NOT NULL DEFAULT '',
    "personal_connected" INTEGER NOT NULL DEFAULT 0,
    "webhook_secret" TEXT NOT NULL DEFAULT '',
    "bot_update_offset" INTEGER NOT NULL DEFAULT 0,
    "ai_provider" TEXT NOT NULL DEFAULT 'local_parser',
    "ollama_text_model" TEXT NOT NULL DEFAULT '',
    "ollama_vision_model" TEXT NOT NULL DEFAULT '',
    "ai_fallback_local" INTEGER NOT NULL DEFAULT 1,
    "parsing_priority" TEXT NOT NULL DEFAULT 'regex_smart_then_byok',
    "byok_provider" TEXT NOT NULL DEFAULT 'gemini',
    "byok_api_key_enc" TEXT NOT NULL DEFAULT '',
    "byok_key_prefix" TEXT NOT NULL DEFAULT '',
    "byok_model" TEXT NOT NULL DEFAULT '',
    "byok_base_url" TEXT NOT NULL DEFAULT '',
    "global_execution_mode" TEXT NOT NULL DEFAULT 'manual',
    "default_lot" DOUBLE PRECISION NOT NULL DEFAULT 0.10,
    "default_tp_mode" TEXT NOT NULL DEFAULT 'split_lot',
    "auto_tp_rr_ratio" DOUBLE PRECISION NOT NULL DEFAULT 2.0,
    "max_tp_count" INTEGER NOT NULL DEFAULT 0,
    "auto_close_pending_on_last_tp" INTEGER NOT NULL DEFAULT 1,
    "polling_interval_sec" INTEGER NOT NULL DEFAULT 15,
    "sync_uid" TEXT NOT NULL DEFAULT '',
    "updated_at" TEXT NOT NULL DEFAULT '',

    CONSTRAINT "telegram_settings_pkey" PRIMARY KEY ("owner_user_id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "telegram_channels" (
    "id" SERIAL NOT NULL,
    "owner_user_id" INTEGER NOT NULL,
    "channel_identifier" TEXT NOT NULL,
    "normalized_identifier" TEXT NOT NULL,
    "channel_type" TEXT NOT NULL,
    "label" TEXT NOT NULL DEFAULT '',
    "source_mode" TEXT NOT NULL DEFAULT 'auto',
    "signal_content_mode" TEXT NOT NULL DEFAULT 'both',
    "enabled" INTEGER NOT NULL DEFAULT 1,
    "execution_mode" TEXT NOT NULL DEFAULT 'inherit',
    "tp_mode" TEXT NOT NULL DEFAULT 'inherit',
    "max_tp_count" INTEGER,
    "auto_close_pending_on_last_tp" TEXT NOT NULL DEFAULT 'inherit',
    "master_lot" DOUBLE PRECISION,
    "target_account_ids" TEXT NOT NULL DEFAULT '[]',
    "last_external_message_id" INTEGER NOT NULL DEFAULT 0,
    "last_synced_at" TEXT,
    "last_error" TEXT NOT NULL DEFAULT '',
    "sync_uid" TEXT NOT NULL DEFAULT '',
    "created_at" TEXT NOT NULL DEFAULT '',
    "updated_at" TEXT NOT NULL DEFAULT '',

    CONSTRAINT "telegram_channels_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "telegram_messages" (
    "id" SERIAL NOT NULL,
    "owner_user_id" INTEGER NOT NULL,
    "channel_id" INTEGER,
    "channel_label" TEXT NOT NULL DEFAULT '',
    "channel_identifier" TEXT NOT NULL DEFAULT '',
    "external_message_id" INTEGER NOT NULL DEFAULT 0,
    "content_hash" TEXT NOT NULL DEFAULT '',
    "raw_text" TEXT NOT NULL,
    "media_kind" TEXT NOT NULL DEFAULT 'text',
    "image_sha256" TEXT NOT NULL DEFAULT '',
    "image_rel_path" TEXT NOT NULL DEFAULT '',
    "message_date" TEXT NOT NULL DEFAULT '',
    "status" TEXT NOT NULL DEFAULT 'PARSING',
    "parse_source" TEXT NOT NULL DEFAULT 'none',
    "learned_format_id" INTEGER,
    "parsed_json" TEXT NOT NULL DEFAULT '',
    "error_message" TEXT NOT NULL DEFAULT '',
    "created_signal_ids" TEXT NOT NULL DEFAULT '[]',
    "sync_uid" TEXT NOT NULL DEFAULT '',
    "created_at" TEXT NOT NULL DEFAULT '',
    "updated_at" TEXT NOT NULL DEFAULT '',

    CONSTRAINT "telegram_messages_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "telegram_signal_formats" (
    "id" SERIAL NOT NULL,
    "owner_user_id" INTEGER,
    "created_by_name" TEXT NOT NULL DEFAULT '',
    "signature" TEXT NOT NULL,
    "template_preview" TEXT NOT NULL,
    "extraction_rules_json" TEXT NOT NULL DEFAULT '{}',
    "sample_raw" TEXT NOT NULL DEFAULT '',
    "sample_symbol" TEXT NOT NULL DEFAULT '',
    "sample_action" TEXT NOT NULL DEFAULT '',
    "has_zone" INTEGER NOT NULL DEFAULT 0,
    "tp_count" INTEGER NOT NULL DEFAULT 0,
    "enabled" INTEGER NOT NULL DEFAULT 1,
    "source_type" TEXT NOT NULL DEFAULT 'auto_agent',
    "decision_note" TEXT NOT NULL DEFAULT '',
    "use_count" INTEGER NOT NULL DEFAULT 1,
    "last_used_at" TEXT,
    "sync_uid" TEXT NOT NULL DEFAULT '',
    "created_at" TEXT NOT NULL DEFAULT '',
    "updated_at" TEXT NOT NULL DEFAULT '',

    CONSTRAINT "telegram_signal_formats_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "telegram_visual_examples" (
    "id" SERIAL NOT NULL,
    "owner_user_id" INTEGER,
    "created_by_name" TEXT NOT NULL DEFAULT '',
    "channel_id" INTEGER,
    "source_message_id" INTEGER,
    "image_kind" TEXT NOT NULL DEFAULT 'chart',
    "image_sha256" TEXT NOT NULL DEFAULT '',
    "image_rel_path" TEXT NOT NULL DEFAULT '',
    "caption_sample" TEXT NOT NULL DEFAULT '',
    "expected_json" TEXT NOT NULL DEFAULT '{}',
    "visual_notes" TEXT NOT NULL DEFAULT '',
    "enabled" INTEGER NOT NULL DEFAULT 1,
    "use_count" INTEGER NOT NULL DEFAULT 0,
    "last_used_at" TEXT,
    "sync_uid" TEXT NOT NULL DEFAULT '',
    "created_at" TEXT NOT NULL DEFAULT '',
    "updated_at" TEXT NOT NULL DEFAULT '',

    CONSTRAINT "telegram_visual_examples_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "account_journal_notes" (
    "id" SERIAL NOT NULL,
    "owner_user_id" INTEGER NOT NULL,
    "account_id" INTEGER NOT NULL,
    "title" TEXT NOT NULL DEFAULT '',
    "mood_tag" TEXT NOT NULL DEFAULT 'Analyse',
    "note" TEXT NOT NULL,
    "linked_trade_id" INTEGER,
    "equity_at_note" DOUBLE PRECISION,
    "sync_uid" TEXT NOT NULL DEFAULT '',
    "created_at" TEXT NOT NULL DEFAULT '',
    "updated_at" TEXT NOT NULL DEFAULT '',

    CONSTRAINT "account_journal_notes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "user_protection_settings" (
    "owner_user_id" INTEGER NOT NULL,
    "global_be_enabled" INTEGER NOT NULL DEFAULT 0,
    "global_be_trigger_mode" TEXT NOT NULL DEFAULT 'pips',
    "global_be_trigger_value" DOUBLE PRECISION NOT NULL DEFAULT 20,
    "global_be_offset_pips" DOUBLE PRECISION NOT NULL DEFAULT 2,
    "global_trailing_enabled" INTEGER NOT NULL DEFAULT 0,
    "global_trailing_mode" TEXT NOT NULL DEFAULT 'percent',
    "global_trailing_activation_mode" TEXT NOT NULL DEFAULT 'pips',
    "global_trailing_activation_value" DOUBLE PRECISION NOT NULL DEFAULT 30,
    "global_trailing_value" DOUBLE PRECISION NOT NULL DEFAULT 50,
    "pending_expiry_enabled" INTEGER NOT NULL DEFAULT 0,
    "pending_expiry_value" DOUBLE PRECISION NOT NULL DEFAULT 24,
    "pending_expiry_unit" TEXT NOT NULL DEFAULT 'hours',
    "global_daily_drawdown_enabled" INTEGER NOT NULL DEFAULT 0,
    "global_daily_drawdown_percent" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "global_daily_drawdown_action" TEXT NOT NULL DEFAULT 'close_and_block',
    "sync_uid" TEXT NOT NULL DEFAULT '',
    "updated_at" TEXT NOT NULL DEFAULT '',

    CONSTRAINT "user_protection_settings_pkey" PRIMARY KEY ("owner_user_id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "agent_skill_logs" (
    "id" SERIAL NOT NULL,
    "version" TEXT NOT NULL DEFAULT '1.0.0',
    "title" TEXT NOT NULL,
    "category" TEXT NOT NULL DEFAULT 'architecture',
    "summary" TEXT NOT NULL,
    "impact_area" TEXT NOT NULL DEFAULT '',
    "status" TEXT NOT NULL DEFAULT 'done',
    "completed_at" TEXT NOT NULL DEFAULT '',
    "created_by" TEXT NOT NULL DEFAULT 'Agent IA',
    "sync_uid" TEXT NOT NULL DEFAULT '',
    "created_at" TEXT NOT NULL DEFAULT '',
    "updated_at" TEXT NOT NULL DEFAULT '',

    CONSTRAINT "agent_skill_logs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "uniq_sync_tombstones_pair" ON "sync_tombstones"("table_name", "sync_uid");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "users_matricule_key" ON "users"("matricule");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "users_email_key" ON "users"("email");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "idx_users_sync_uid" ON "users"("sync_uid");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "idx_sessions_user_id" ON "sessions"("user_id");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "idx_subscription_profiles_sync_uid" ON "subscription_profiles"("sync_uid");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "idx_platform_settings_sync_uid" ON "platform_settings"("sync_uid");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "idx_payment_methods_sync_uid" ON "payment_methods"("sync_uid");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "subscriptions_user_id_key" ON "subscriptions"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "subscriptions_matricule_key" ON "subscriptions"("matricule");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "idx_subscriptions_sync_uid" ON "subscriptions"("sync_uid");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "idx_mt5_accounts_owner" ON "mt5_accounts"("owner_user_id");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "idx_mt5_accounts_token_hash" ON "mt5_accounts"("bridge_token_hash");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "idx_mt5_accounts_sync_uid" ON "mt5_accounts"("sync_uid");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "idx_signals_owner" ON "signals"("owner_user_id");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "idx_signals_sync_uid" ON "signals"("sync_uid");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "idx_trade_exec_account_status" ON "trade_executions"("account_id", "status");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "idx_trade_executions_sync_uid" ON "trade_executions"("sync_uid");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "idx_bridge_cmd_account_status" ON "bridge_commands"("account_id", "status");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "idx_bridge_commands_sync_uid" ON "bridge_commands"("sync_uid");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "idx_terminal_errors_sync_uid" ON "terminal_errors"("sync_uid");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "idx_execution_logs_owner" ON "execution_logs"("owner_user_id");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "idx_execution_logs_sync_uid" ON "execution_logs"("sync_uid");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "idx_equity_snapshots_owner" ON "equity_snapshots"("owner_user_id");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "idx_equity_snapshots_sync_uid" ON "equity_snapshots"("sync_uid");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "idx_telegram_settings_sync_uid" ON "telegram_settings"("sync_uid");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "idx_telegram_channels_sync_uid" ON "telegram_channels"("sync_uid");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "uniq_tg_channels_owner_ident" ON "telegram_channels"("owner_user_id", "normalized_identifier");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "idx_telegram_messages_owner" ON "telegram_messages"("owner_user_id", "id");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "idx_telegram_messages_channel_ext" ON "telegram_messages"("channel_id", "external_message_id");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "idx_telegram_messages_sync_uid" ON "telegram_messages"("sync_uid");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "telegram_signal_formats_signature_key" ON "telegram_signal_formats"("signature");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "idx_telegram_formats_global" ON "telegram_signal_formats"("use_count", "id");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "idx_telegram_signal_formats_sync_uid" ON "telegram_signal_formats"("sync_uid");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "idx_telegram_visual_examples_owner" ON "telegram_visual_examples"("owner_user_id", "enabled", "channel_id");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "idx_telegram_visual_examples_sync_uid" ON "telegram_visual_examples"("sync_uid");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "idx_account_journal_notes_acc" ON "account_journal_notes"("account_id", "id");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "idx_account_journal_notes_sync_uid" ON "account_journal_notes"("sync_uid");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "idx_user_protection_settings_sync_uid" ON "user_protection_settings"("sync_uid");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "idx_agent_skill_logs_date" ON "agent_skill_logs"("completed_at", "id");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "idx_agent_skill_logs_sync_uid" ON "agent_skill_logs"("sync_uid");

-- AddForeignKey
DO $$ BEGIN
    ALTER TABLE "sessions" ADD CONSTRAINT "sessions_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- AddForeignKey
DO $$ BEGIN
    ALTER TABLE "subscriptions" ADD CONSTRAINT "subscriptions_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- AddForeignKey
DO $$ BEGIN
    ALTER TABLE "subscriptions" ADD CONSTRAINT "subscriptions_profile_id_fkey" FOREIGN KEY ("profile_id") REFERENCES "subscription_profiles"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- AddForeignKey
DO $$ BEGIN
    ALTER TABLE "subscriptions" ADD CONSTRAINT "subscriptions_payment_method_id_fkey" FOREIGN KEY ("payment_method_id") REFERENCES "payment_methods"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- AddForeignKey
DO $$ BEGIN
    ALTER TABLE "subscriptions" ADD CONSTRAINT "subscriptions_validated_by_fkey" FOREIGN KEY ("validated_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- AddForeignKey
DO $$ BEGIN
    ALTER TABLE "mt5_accounts" ADD CONSTRAINT "mt5_accounts_owner_user_id_fkey" FOREIGN KEY ("owner_user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- AddForeignKey
DO $$ BEGIN
    ALTER TABLE "signals" ADD CONSTRAINT "signals_owner_user_id_fkey" FOREIGN KEY ("owner_user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- AddForeignKey
DO $$ BEGIN
    ALTER TABLE "signals" ADD CONSTRAINT "signals_master_account_id_fkey" FOREIGN KEY ("master_account_id") REFERENCES "mt5_accounts"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- AddForeignKey
DO $$ BEGIN
    ALTER TABLE "signals" ADD CONSTRAINT "signals_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- AddForeignKey
DO $$ BEGIN
    ALTER TABLE "trade_executions" ADD CONSTRAINT "trade_executions_signal_id_fkey" FOREIGN KEY ("signal_id") REFERENCES "signals"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- AddForeignKey
DO $$ BEGIN
    ALTER TABLE "trade_executions" ADD CONSTRAINT "trade_executions_account_id_fkey" FOREIGN KEY ("account_id") REFERENCES "mt5_accounts"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- AddForeignKey
DO $$ BEGIN
    ALTER TABLE "bridge_commands" ADD CONSTRAINT "bridge_commands_account_id_fkey" FOREIGN KEY ("account_id") REFERENCES "mt5_accounts"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- AddForeignKey
DO $$ BEGIN
    ALTER TABLE "terminal_errors" ADD CONSTRAINT "terminal_errors_owner_user_id_fkey" FOREIGN KEY ("owner_user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- AddForeignKey
DO $$ BEGIN
    ALTER TABLE "terminal_errors" ADD CONSTRAINT "terminal_errors_account_id_fkey" FOREIGN KEY ("account_id") REFERENCES "mt5_accounts"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- AddForeignKey
DO $$ BEGIN
    ALTER TABLE "execution_logs" ADD CONSTRAINT "execution_logs_owner_user_id_fkey" FOREIGN KEY ("owner_user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- AddForeignKey
DO $$ BEGIN
    ALTER TABLE "equity_snapshots" ADD CONSTRAINT "equity_snapshots_owner_user_id_fkey" FOREIGN KEY ("owner_user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- AddForeignKey
DO $$ BEGIN
    ALTER TABLE "telegram_settings" ADD CONSTRAINT "telegram_settings_owner_user_id_fkey" FOREIGN KEY ("owner_user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- AddForeignKey
DO $$ BEGIN
    ALTER TABLE "telegram_channels" ADD CONSTRAINT "telegram_channels_owner_user_id_fkey" FOREIGN KEY ("owner_user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- AddForeignKey
DO $$ BEGIN
    ALTER TABLE "telegram_messages" ADD CONSTRAINT "telegram_messages_owner_user_id_fkey" FOREIGN KEY ("owner_user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- AddForeignKey
DO $$ BEGIN
    ALTER TABLE "telegram_messages" ADD CONSTRAINT "telegram_messages_channel_id_fkey" FOREIGN KEY ("channel_id") REFERENCES "telegram_channels"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- AddForeignKey
DO $$ BEGIN
    ALTER TABLE "telegram_signal_formats" ADD CONSTRAINT "telegram_signal_formats_owner_user_id_fkey" FOREIGN KEY ("owner_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- AddForeignKey
DO $$ BEGIN
    ALTER TABLE "telegram_visual_examples" ADD CONSTRAINT "telegram_visual_examples_owner_user_id_fkey" FOREIGN KEY ("owner_user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- AddForeignKey
DO $$ BEGIN
    ALTER TABLE "telegram_visual_examples" ADD CONSTRAINT "telegram_visual_examples_channel_id_fkey" FOREIGN KEY ("channel_id") REFERENCES "telegram_channels"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- AddForeignKey
DO $$ BEGIN
    ALTER TABLE "telegram_visual_examples" ADD CONSTRAINT "telegram_visual_examples_source_message_id_fkey" FOREIGN KEY ("source_message_id") REFERENCES "telegram_messages"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- AddForeignKey
DO $$ BEGIN
    ALTER TABLE "account_journal_notes" ADD CONSTRAINT "account_journal_notes_owner_user_id_fkey" FOREIGN KEY ("owner_user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- AddForeignKey
DO $$ BEGIN
    ALTER TABLE "account_journal_notes" ADD CONSTRAINT "account_journal_notes_account_id_fkey" FOREIGN KEY ("account_id") REFERENCES "mt5_accounts"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- AddForeignKey
DO $$ BEGIN
    ALTER TABLE "account_journal_notes" ADD CONSTRAINT "account_journal_notes_linked_trade_id_fkey" FOREIGN KEY ("linked_trade_id") REFERENCES "trade_executions"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- AddForeignKey
DO $$ BEGIN
    ALTER TABLE "user_protection_settings" ADD CONSTRAINT "user_protection_settings_owner_user_id_fkey" FOREIGN KEY ("owner_user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- Security: Enable RLS on all 24 tables to block direct public PostgREST anon access.
-- The Render.com Express backend connects server-side via DATABASE_URL / DIRECT_URL.
ALTER TABLE "platform_secrets" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "app_migrations" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "sync_tombstones" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "users" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "sessions" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "subscription_profiles" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "platform_settings" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "payment_methods" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "subscriptions" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "mt5_accounts" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "signals" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "trade_executions" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "bridge_commands" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "terminal_errors" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "execution_logs" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "equity_snapshots" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "telegram_settings" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "telegram_channels" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "telegram_messages" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "telegram_signal_formats" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "telegram_visual_examples" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "account_journal_notes" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "user_protection_settings" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "agent_skill_logs" ENABLE ROW LEVEL SECURITY;
