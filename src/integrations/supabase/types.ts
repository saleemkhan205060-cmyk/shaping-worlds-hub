export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "14.5"
  }
  public: {
    Tables: {
      admin_activity_logs: {
        Row: {
          action: string
          admin_id: string
          created_at: string
          details: Json | null
          id: string
          ip_address: string | null
          target_id: string | null
          target_type: string | null
        }
        ComputedFields: never
        Insert: {
          action: string
          admin_id: string
          created_at?: string
          details?: Json | null
          id?: string
          ip_address?: string | null
          target_id?: string | null
          target_type?: string | null
        }
        Update: {
          action?: string
          admin_id?: string
          created_at?: string
          details?: Json | null
          id?: string
          ip_address?: string | null
          target_id?: string | null
          target_type?: string | null
        }
        Relationships: []
      }
      admin_failed_logins: {
        Row: {
          created_at: string
          email: string
          id: string
          ip_address: string | null
          reason: string | null
          user_agent: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          email: string
          id?: string
          ip_address?: string | null
          reason?: string | null
          user_agent?: string | null
        }
        Update: {
          created_at?: string
          email?: string
          id?: string
          ip_address?: string | null
          reason?: string | null
          user_agent?: string | null
        }
        Relationships: []
      }
      admin_login_history: {
        Row: {
          created_at: string
          id: string
          ip_address: string | null
          success: boolean
          user_agent: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          ip_address?: string | null
          success?: boolean
          user_agent?: string | null
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          ip_address?: string | null
          success?: boolean
          user_agent?: string | null
          user_id?: string
        }
        Relationships: []
      }
      adult_confirmations: {
        Row: {
          confirmed_at: string
          date_of_birth: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          confirmed_at?: string
          date_of_birth: string
          user_id: string
        }
        Update: {
          confirmed_at?: string
          date_of_birth?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "adult_confirmations_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: true
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      app_notifications: {
        Row: {
          body: string
          broadcast: boolean
          created_at: string
          id: string
          sent_by: string | null
          target_user_ids: string[] | null
          title: string
        }
        ComputedFields: never
        Insert: {
          body: string
          broadcast?: boolean
          created_at?: string
          id?: string
          sent_by?: string | null
          target_user_ids?: string[] | null
          title: string
        }
        Update: {
          body?: string
          broadcast?: boolean
          created_at?: string
          id?: string
          sent_by?: string | null
          target_user_ids?: string[] | null
          title?: string
        }
        Relationships: []
      }
      app_settings: {
        Row: {
          app_name: string
          banner_url: string | null
          contact_email: string | null
          contact_phone: string | null
          id: number
          logo_url: string | null
          maintenance_mode: boolean
          privacy_policy: string | null
          terms: string | null
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          app_name?: string
          banner_url?: string | null
          contact_email?: string | null
          contact_phone?: string | null
          id?: number
          logo_url?: string | null
          maintenance_mode?: boolean
          privacy_policy?: string | null
          terms?: string | null
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          app_name?: string
          banner_url?: string | null
          contact_email?: string | null
          contact_phone?: string | null
          id?: number
          logo_url?: string | null
          maintenance_mode?: boolean
          privacy_policy?: string | null
          terms?: string | null
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: []
      }
      coin_activity_rewards: {
        Row: {
          coins: number
          daily_limit: number
          enabled: boolean
          key: string
          label: string
          sort_order: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          coins?: number
          daily_limit?: number
          enabled?: boolean
          key: string
          label: string
          sort_order?: number
          updated_at?: string
        }
        Update: {
          coins?: number
          daily_limit?: number
          enabled?: boolean
          key?: string
          label?: string
          sort_order?: number
          updated_at?: string
        }
        Relationships: []
      }
      coin_entitlements: {
        Row: {
          cancelled_at: string | null
          cancelled_by: string | null
          cost: number
          created_at: string
          effect: string
          ends_at: string
          id: string
          item_name: string
          spend_item_id: string | null
          starts_at: string
          transaction_id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          cancelled_at?: string | null
          cancelled_by?: string | null
          cost: number
          created_at?: string
          effect: string
          ends_at: string
          id?: string
          item_name: string
          spend_item_id?: string | null
          starts_at: string
          transaction_id: string
          user_id: string
        }
        Update: {
          cancelled_at?: string | null
          cancelled_by?: string | null
          cost?: number
          created_at?: string
          effect?: string
          ends_at?: string
          id?: string
          item_name?: string
          spend_item_id?: string | null
          starts_at?: string
          transaction_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "coin_entitlements_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      coin_gifts: {
        Row: {
          cost: number
          created_at: string
          creator_reward_amount: number
          icon: string | null
          id: string
          item_name: string
          post_id: string | null
          purchased_cost: number
          recipient_id: string
          request_id: string | null
          sender_id: string
          spend_item_id: string | null
          transaction_id: string
        }
        ComputedFields: never
        Insert: {
          cost: number
          created_at?: string
          creator_reward_amount?: number
          icon?: string | null
          id?: string
          item_name: string
          post_id?: string | null
          purchased_cost?: number
          recipient_id: string
          request_id?: string | null
          sender_id: string
          spend_item_id?: string | null
          transaction_id: string
        }
        Update: {
          cost?: number
          created_at?: string
          creator_reward_amount?: number
          icon?: string | null
          id?: string
          item_name?: string
          post_id?: string | null
          purchased_cost?: number
          recipient_id?: string
          request_id?: string | null
          sender_id?: string
          spend_item_id?: string | null
          transaction_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "coin_gifts_post_id_fkey"
            columns: ["post_id"]
            isOneToOne: false
            referencedRelation: "posts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "coin_gifts_recipient_id_fkey"
            columns: ["recipient_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "coin_gifts_sender_id_fkey"
            columns: ["sender_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      coin_packages: {
        Row: {
          bonus_coins: number
          coins: number
          created_at: string
          currency: string
          enabled: boolean
          id: string
          name: string
          play_product_id: string | null
          price: number
          sort_order: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          bonus_coins?: number
          coins: number
          created_at?: string
          currency?: string
          enabled?: boolean
          id?: string
          name: string
          play_product_id?: string | null
          price: number
          sort_order?: number
          updated_at?: string
        }
        Update: {
          bonus_coins?: number
          coins?: number
          created_at?: string
          currency?: string
          enabled?: boolean
          id?: string
          name?: string
          play_product_id?: string | null
          price?: number
          sort_order?: number
          updated_at?: string
        }
        Relationships: []
      }
      coin_play_purchases: {
        Row: {
          coins_credited: number
          consumption_state: string
          id: string
          order_id: string | null
          package_id: string
          product_id: string
          purchase_token_ciphertext: string | null
          purchase_token_hash: string
          purchase_token_key_version: number | null
          purchase_token_nonce: string | null
          purchased_at: string
          refund_review_state: string
          status: string
          transaction_id: string | null
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          coins_credited: number
          consumption_state?: string
          id?: string
          order_id?: string | null
          package_id: string
          product_id: string
          purchase_token_ciphertext?: string | null
          purchase_token_hash: string
          purchase_token_key_version?: number | null
          purchase_token_nonce?: string | null
          purchased_at?: string
          refund_review_state?: string
          status?: string
          transaction_id?: string | null
          updated_at?: string
          user_id: string
        }
        Update: {
          coins_credited?: number
          consumption_state?: string
          id?: string
          order_id?: string | null
          package_id?: string
          product_id?: string
          purchase_token_ciphertext?: string | null
          purchase_token_hash?: string
          purchase_token_key_version?: number | null
          purchase_token_nonce?: string | null
          purchased_at?: string
          refund_review_state?: string
          status?: string
          transaction_id?: string | null
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "coin_play_purchases_package_id_fkey"
            columns: ["package_id"]
            isOneToOne: false
            referencedRelation: "coin_packages"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "coin_play_purchases_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      coin_play_refund_reversals: {
        Row: {
          coins_deficit: number
          coins_due: number
          coins_reversed: number
          confirmed_at: string
          confirmed_by: string
          creator_rewards_review_required: boolean
          id: string
          pubsub_message_id: string
          purchase_id: string | null
          transaction_id: string | null
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          coins_deficit: number
          coins_due: number
          coins_reversed: number
          confirmed_at?: string
          confirmed_by: string
          creator_rewards_review_required?: boolean
          id?: string
          pubsub_message_id: string
          purchase_id?: string | null
          transaction_id?: string | null
          user_id?: string | null
        }
        Update: {
          coins_deficit?: number
          coins_due?: number
          coins_reversed?: number
          confirmed_at?: string
          confirmed_by?: string
          creator_rewards_review_required?: boolean
          id?: string
          pubsub_message_id?: string
          purchase_id?: string | null
          transaction_id?: string | null
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "coin_play_refund_reversals_purchase_id_fkey"
            columns: ["purchase_id"]
            isOneToOne: true
            referencedRelation: "coin_play_purchases"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "coin_play_refund_reversals_transaction_id_fkey"
            columns: ["transaction_id"]
            isOneToOne: false
            referencedRelation: "coin_transactions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "coin_play_refund_reversals_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      coin_play_rtdn_events: {
        Row: {
          event_time_millis: number | null
          id: string
          notification_kind: string
          notification_type: number | null
          processed_at: string | null
          processing_state: string
          product_id: string | null
          pubsub_message_id: string
          purchase_token_hash: string | null
          received_at: string
        }
        ComputedFields: never
        Insert: {
          event_time_millis?: number | null
          id?: string
          notification_kind: string
          notification_type?: number | null
          processed_at?: string | null
          processing_state?: string
          product_id?: string | null
          pubsub_message_id: string
          purchase_token_hash?: string | null
          received_at?: string
        }
        Update: {
          event_time_millis?: number | null
          id?: string
          notification_kind?: string
          notification_type?: number | null
          processed_at?: string | null
          processing_state?: string
          product_id?: string | null
          pubsub_message_id?: string
          purchase_token_hash?: string | null
          received_at?: string
        }
        Relationships: []
      }
      coin_profile_design_active: {
        Row: {
          design_id: string
          design_type: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          design_id: string
          design_type: string
          updated_at?: string
          user_id: string
        }
        Update: {
          design_id?: string
          design_type?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "coin_profile_design_active_design_id_fkey"
            columns: ["design_id"]
            isOneToOne: false
            referencedRelation: "coin_profile_designs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "coin_profile_design_active_user_id_design_id_fkey"
            columns: ["user_id", "design_id"]
            isOneToOne: false
            referencedRelation: "coin_profile_design_ownership"
            referencedColumns: ["user_id", "design_id"]
          },
          {
            foreignKeyName: "coin_profile_design_active_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      coin_profile_design_ownership: {
        Row: {
          design_id: string
          id: string
          purchased_at: string
          transaction_id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          design_id: string
          id?: string
          purchased_at?: string
          transaction_id: string
          user_id: string
        }
        Update: {
          design_id?: string
          id?: string
          purchased_at?: string
          transaction_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "coin_profile_design_ownership_design_id_fkey"
            columns: ["design_id"]
            isOneToOne: false
            referencedRelation: "coin_profile_designs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "coin_profile_design_ownership_transaction_id_fkey"
            columns: ["transaction_id"]
            isOneToOne: false
            referencedRelation: "coin_transactions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "coin_profile_design_ownership_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      coin_profile_designs: {
        Row: {
          asset_url: string
          cost: number
          created_at: string
          description: string | null
          design_type: string
          enabled: boolean
          id: string
          name: string
          preview_url: string | null
          sort_order: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          asset_url: string
          cost: number
          created_at?: string
          description?: string | null
          design_type: string
          enabled?: boolean
          id?: string
          name: string
          preview_url?: string | null
          sort_order?: number
          updated_at?: string
        }
        Update: {
          asset_url?: string
          cost?: number
          created_at?: string
          description?: string | null
          design_type?: string
          enabled?: boolean
          id?: string
          name?: string
          preview_url?: string | null
          sort_order?: number
          updated_at?: string
        }
        Relationships: []
      }
      coin_referral_codes: {
        Row: {
          code: string
          created_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          code: string
          created_at?: string
          user_id: string
        }
        Update: {
          code?: string
          created_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "coin_referral_codes_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: true
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      coin_referrals: {
        Row: {
          created_at: string
          decided_at: string | null
          id: string
          note: string | null
          referred_id: string
          referrer_id: string
          status: string
          transaction_id: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          decided_at?: string | null
          id?: string
          note?: string | null
          referred_id: string
          referrer_id: string
          status?: string
          transaction_id?: string | null
        }
        Update: {
          created_at?: string
          decided_at?: string | null
          id?: string
          note?: string | null
          referred_id?: string
          referrer_id?: string
          status?: string
          transaction_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "coin_referrals_referred_id_fkey"
            columns: ["referred_id"]
            isOneToOne: true
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "coin_referrals_referrer_id_fkey"
            columns: ["referrer_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      coin_settings: {
        Row: {
          daily_login_coins: number
          enabled: boolean
          id: number
          purchases_enabled: boolean
          referral_coins: number
          referral_daily_limit: number
          test_mode: boolean
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          daily_login_coins?: number
          enabled?: boolean
          id?: number
          purchases_enabled?: boolean
          referral_coins?: number
          referral_daily_limit?: number
          test_mode?: boolean
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          daily_login_coins?: number
          enabled?: boolean
          id?: number
          purchases_enabled?: boolean
          referral_coins?: number
          referral_daily_limit?: number
          test_mode?: boolean
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: []
      }
      coin_spend_items: {
        Row: {
          category: string
          cost: number
          created_at: string
          duration_hours: number | null
          effect: string | null
          enabled: boolean
          icon: string | null
          id: string
          name: string
          sort_order: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          category: string
          cost: number
          created_at?: string
          duration_hours?: number | null
          effect?: string | null
          enabled?: boolean
          icon?: string | null
          id?: string
          name: string
          sort_order?: number
          updated_at?: string
        }
        Update: {
          category?: string
          cost?: number
          created_at?: string
          duration_hours?: number | null
          effect?: string | null
          enabled?: boolean
          icon?: string | null
          id?: string
          name?: string
          sort_order?: number
          updated_at?: string
        }
        Relationships: []
      }
      coin_transactions: {
        Row: {
          amount: number
          balance_after: number
          created_at: string
          created_by: string | null
          free_balance_after: number
          id: string
          kind: string
          purchased_balance_after: number
          reason: string
          reference: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          amount: number
          balance_after: number
          created_at?: string
          created_by?: string | null
          free_balance_after?: number
          id?: string
          kind: string
          purchased_balance_after?: number
          reason: string
          reference?: string | null
          user_id: string
        }
        Update: {
          amount?: number
          balance_after?: number
          created_at?: string
          created_by?: string | null
          free_balance_after?: number
          id?: string
          kind?: string
          purchased_balance_after?: number
          reason?: string
          reference?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "coin_transactions_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      coin_wallets: {
        Row: {
          balance: number
          created_at: string
          free_balance: number
          lifetime_earned: number
          lifetime_spent: number
          purchased_balance: number
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          balance?: number
          created_at?: string
          free_balance?: number
          lifetime_earned?: number
          lifetime_spent?: number
          purchased_balance?: number
          updated_at?: string
          user_id: string
        }
        Update: {
          balance?: number
          created_at?: string
          free_balance?: number
          lifetime_earned?: number
          lifetime_spent?: number
          purchased_balance?: number
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "coin_wallets_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: true
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      creator_reward_transactions: {
        Row: {
          amount: number
          balance_after: number
          created_at: string
          gift_id: string | null
          id: string
          reason: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          amount: number
          balance_after: number
          created_at?: string
          gift_id?: string | null
          id?: string
          reason?: string
          user_id: string
        }
        Update: {
          amount?: number
          balance_after?: number
          created_at?: string
          gift_id?: string | null
          id?: string
          reason?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "creator_reward_transactions_gift_id_fkey"
            columns: ["gift_id"]
            isOneToOne: true
            referencedRelation: "coin_gifts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "creator_reward_transactions_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      creator_reward_wallets: {
        Row: {
          balance: number
          lifetime_earned: number
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          balance?: number
          lifetime_earned?: number
          updated_at?: string
          user_id: string
        }
        Update: {
          balance?: number
          lifetime_earned?: number
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "creator_reward_wallets_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: true
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      email_send_log: {
        Row: {
          created_at: string
          error_message: string | null
          id: string
          message_id: string | null
          metadata: Json | null
          recipient_email: string
          status: string
          template_name: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          error_message?: string | null
          id?: string
          message_id?: string | null
          metadata?: Json | null
          recipient_email: string
          status: string
          template_name: string
        }
        Update: {
          created_at?: string
          error_message?: string | null
          id?: string
          message_id?: string | null
          metadata?: Json | null
          recipient_email?: string
          status?: string
          template_name?: string
        }
        Relationships: []
      }
      email_send_state: {
        Row: {
          auth_email_ttl_minutes: number
          batch_size: number
          id: number
          retry_after_until: string | null
          send_delay_ms: number
          transactional_email_ttl_minutes: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          auth_email_ttl_minutes?: number
          batch_size?: number
          id?: number
          retry_after_until?: string | null
          send_delay_ms?: number
          transactional_email_ttl_minutes?: number
          updated_at?: string
        }
        Update: {
          auth_email_ttl_minutes?: number
          batch_size?: number
          id?: number
          retry_after_until?: string | null
          send_delay_ms?: number
          transactional_email_ttl_minutes?: number
          updated_at?: string
        }
        Relationships: []
      }
      email_unsubscribe_tokens: {
        Row: {
          created_at: string
          email: string
          id: string
          token: string
          used_at: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          email: string
          id?: string
          token: string
          used_at?: string | null
        }
        Update: {
          created_at?: string
          email?: string
          id?: string
          token?: string
          used_at?: string | null
        }
        Relationships: []
      }
      follows: {
        Row: {
          created_at: string
          follower_id: string
          following_id: string
          id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          follower_id: string
          following_id: string
          id?: string
        }
        Update: {
          created_at?: string
          follower_id?: string
          following_id?: string
          id?: string
        }
        Relationships: []
      }
      market_products: {
        Row: {
          affiliate_url: string | null
          category: string | null
          created_at: string
          description: string | null
          hashtags: string[] | null
          id: string
          image_url: string
          is_private: boolean
          old_price: number | null
          price: number | null
          title: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          affiliate_url?: string | null
          category?: string | null
          created_at?: string
          description?: string | null
          hashtags?: string[] | null
          id?: string
          image_url: string
          is_private?: boolean
          old_price?: number | null
          price?: number | null
          title: string
          updated_at?: string
          user_id: string
        }
        Update: {
          affiliate_url?: string | null
          category?: string | null
          created_at?: string
          description?: string | null
          hashtags?: string[] | null
          id?: string
          image_url?: string
          is_private?: boolean
          old_price?: number | null
          price?: number | null
          title?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      marriage_interests: {
        Row: {
          created_at: string
          id: string
          target_user_id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          target_user_id: string
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          target_user_id?: string
          user_id?: string
        }
        Relationships: []
      }
      marriage_photos: {
        Row: {
          created_at: string
          id: string
          photo_path: string
          photo_url: string
          position: number
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          photo_path: string
          photo_url: string
          position?: number
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          photo_path?: string
          photo_url?: string
          position?: number
          user_id?: string
        }
        Relationships: []
      }
      marriage_profiles: {
        Row: {
          about: string | null
          age: number | null
          city: string | null
          company: string | null
          consented_at: string | null
          country: string | null
          created_at: string
          date_of_birth: string | null
          diet: string | null
          drinking: string | null
          education: string | null
          family_location: string | null
          family_type: string | null
          family_values: string | null
          gender: string | null
          height: string | null
          hobbies: string | null
          id: string
          income: string | null
          living_in: string | null
          looking_for: string | null
          marital_status: string | null
          marriage_avatar_url: string | null
          mother_tongue: string | null
          nationality: string | null
          other_expectations: string | null
          pref_age: string | null
          pref_city: string | null
          pref_education: string | null
          pref_education_2: string | null
          pref_height: string | null
          pref_income: string | null
          pref_living_in: string | null
          pref_location: string | null
          pref_marital_status: string | null
          pref_nationality: string | null
          pref_profession: string | null
          pref_religion: string | null
          profession: string | null
          religion: string | null
          siblings: string | null
          smoking: string | null
          status: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          about?: string | null
          age?: number | null
          city?: string | null
          company?: string | null
          consented_at?: string | null
          country?: string | null
          created_at?: string
          date_of_birth?: string | null
          diet?: string | null
          drinking?: string | null
          education?: string | null
          family_location?: string | null
          family_type?: string | null
          family_values?: string | null
          gender?: string | null
          height?: string | null
          hobbies?: string | null
          id?: string
          income?: string | null
          living_in?: string | null
          looking_for?: string | null
          marital_status?: string | null
          marriage_avatar_url?: string | null
          mother_tongue?: string | null
          nationality?: string | null
          other_expectations?: string | null
          pref_age?: string | null
          pref_city?: string | null
          pref_education?: string | null
          pref_education_2?: string | null
          pref_height?: string | null
          pref_income?: string | null
          pref_living_in?: string | null
          pref_location?: string | null
          pref_marital_status?: string | null
          pref_nationality?: string | null
          pref_profession?: string | null
          pref_religion?: string | null
          profession?: string | null
          religion?: string | null
          siblings?: string | null
          smoking?: string | null
          status?: string
          updated_at?: string
          user_id: string
        }
        Update: {
          about?: string | null
          age?: number | null
          city?: string | null
          company?: string | null
          consented_at?: string | null
          country?: string | null
          created_at?: string
          date_of_birth?: string | null
          diet?: string | null
          drinking?: string | null
          education?: string | null
          family_location?: string | null
          family_type?: string | null
          family_values?: string | null
          gender?: string | null
          height?: string | null
          hobbies?: string | null
          id?: string
          income?: string | null
          living_in?: string | null
          looking_for?: string | null
          marital_status?: string | null
          marriage_avatar_url?: string | null
          mother_tongue?: string | null
          nationality?: string | null
          other_expectations?: string | null
          pref_age?: string | null
          pref_city?: string | null
          pref_education?: string | null
          pref_education_2?: string | null
          pref_height?: string | null
          pref_income?: string | null
          pref_living_in?: string | null
          pref_location?: string | null
          pref_marital_status?: string | null
          pref_nationality?: string | null
          pref_profession?: string | null
          pref_religion?: string | null
          profession?: string | null
          religion?: string | null
          siblings?: string | null
          smoking?: string | null
          status?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      message_media_checks: {
        Row: {
          checked_at: string
          kind: string
          object_id: string
          object_version: string | null
          path: string
          sensitive: boolean
          uploader_id: string
        }
        ComputedFields: never
        Insert: {
          checked_at?: string
          kind: string
          object_id: string
          object_version?: string | null
          path: string
          sensitive?: boolean
          uploader_id: string
        }
        Update: {
          checked_at?: string
          kind?: string
          object_id?: string
          object_version?: string | null
          path?: string
          sensitive?: boolean
          uploader_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "message_media_checks_uploader_id_fkey"
            columns: ["uploader_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      message_reports: {
        Row: {
          created_at: string
          id: string
          message_id: string
          reason: string
          reporter_id: string
          resolved_at: string | null
          resolved_by: string | null
          status: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          message_id: string
          reason: string
          reporter_id: string
          resolved_at?: string | null
          resolved_by?: string | null
          status?: string
        }
        Update: {
          created_at?: string
          id?: string
          message_id?: string
          reason?: string
          reporter_id?: string
          resolved_at?: string | null
          resolved_by?: string | null
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "message_reports_message_id_fkey"
            columns: ["message_id"]
            isOneToOne: false
            referencedRelation: "messages"
            referencedColumns: ["id"]
          },
        ]
      }
      messages: {
        Row: {
          content: string
          created_at: string
          id: string
          read_at: string | null
          recipient_id: string
          sender_id: string
        }
        ComputedFields: never
        Insert: {
          content: string
          created_at?: string
          id?: string
          read_at?: string | null
          recipient_id: string
          sender_id: string
        }
        Update: {
          content?: string
          created_at?: string
          id?: string
          read_at?: string | null
          recipient_id?: string
          sender_id?: string
        }
        Relationships: []
      }
      moderation_logs: {
        Row: {
          ai_raw: Json | null
          caption: string | null
          category: string | null
          created_at: string
          id: string
          is_private: boolean
          media_path: string | null
          media_type: string
          media_url: string
          published_post_id: string | null
          reason: string | null
          reviewed_at: string | null
          reviewed_by: string | null
          status: string
          thumbnail_url: string | null
          title: string | null
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          ai_raw?: Json | null
          caption?: string | null
          category?: string | null
          created_at?: string
          id?: string
          is_private?: boolean
          media_path?: string | null
          media_type: string
          media_url: string
          published_post_id?: string | null
          reason?: string | null
          reviewed_at?: string | null
          reviewed_by?: string | null
          status?: string
          thumbnail_url?: string | null
          title?: string | null
          updated_at?: string
          user_id: string
        }
        Update: {
          ai_raw?: Json | null
          caption?: string | null
          category?: string | null
          created_at?: string
          id?: string
          is_private?: boolean
          media_path?: string | null
          media_type?: string
          media_url?: string
          published_post_id?: string | null
          reason?: string | null
          reviewed_at?: string | null
          reviewed_by?: string | null
          status?: string
          thumbnail_url?: string | null
          title?: string | null
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      moderation_rules: {
        Row: {
          created_at: string
          created_by: string | null
          enabled: boolean
          id: string
          rule: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          enabled?: boolean
          id?: string
          rule: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          enabled?: boolean
          id?: string
          rule?: string
          updated_at?: string
        }
        Relationships: []
      }
      post_comments: {
        Row: {
          auto_flag_reason: string | null
          content: string
          created_at: string
          id: string
          is_hidden: boolean
          post_id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          auto_flag_reason?: string | null
          content: string
          created_at?: string
          id?: string
          is_hidden?: boolean
          post_id: string
          user_id: string
        }
        Update: {
          auto_flag_reason?: string | null
          content?: string
          created_at?: string
          id?: string
          is_hidden?: boolean
          post_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "post_comments_post_id_fkey"
            columns: ["post_id"]
            isOneToOne: false
            referencedRelation: "posts"
            referencedColumns: ["id"]
          },
        ]
      }
      post_likes: {
        Row: {
          created_at: string
          id: string
          post_id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          post_id: string
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          post_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "post_likes_post_id_fkey"
            columns: ["post_id"]
            isOneToOne: false
            referencedRelation: "posts"
            referencedColumns: ["id"]
          },
        ]
      }
      post_reports: {
        Row: {
          created_at: string
          id: string
          post_id: string
          reason: string | null
          reporter_id: string | null
          resolved_at: string | null
          resolved_by: string | null
          status: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          post_id: string
          reason?: string | null
          reporter_id?: string | null
          resolved_at?: string | null
          resolved_by?: string | null
          status?: string
        }
        Update: {
          created_at?: string
          id?: string
          post_id?: string
          reason?: string | null
          reporter_id?: string | null
          resolved_at?: string | null
          resolved_by?: string | null
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "post_reports_post_id_fkey"
            columns: ["post_id"]
            isOneToOne: false
            referencedRelation: "posts"
            referencedColumns: ["id"]
          },
        ]
      }
      post_shares: {
        Row: {
          created_at: string
          id: string
          post_id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          post_id: string
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          post_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "post_shares_post_id_fkey"
            columns: ["post_id"]
            isOneToOne: false
            referencedRelation: "posts"
            referencedColumns: ["id"]
          },
        ]
      }
      posts: {
        Row: {
          auto_flag_reason: string | null
          caption: string | null
          category: string | null
          created_at: string
          id: string
          is_hidden: boolean
          is_pinned: boolean
          is_private: boolean
          media_type: string
          media_url: string | null
          text_style: Json | null
          thumbnail_title: string | null
          thumbnail_url: string | null
          title: string | null
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          auto_flag_reason?: string | null
          caption?: string | null
          category?: string | null
          created_at?: string
          id?: string
          is_hidden?: boolean
          is_pinned?: boolean
          is_private?: boolean
          media_type: string
          media_url?: string | null
          text_style?: Json | null
          thumbnail_title?: string | null
          thumbnail_url?: string | null
          title?: string | null
          updated_at?: string
          user_id: string
        }
        Update: {
          auto_flag_reason?: string | null
          caption?: string | null
          category?: string | null
          created_at?: string
          id?: string
          is_hidden?: boolean
          is_pinned?: boolean
          is_private?: boolean
          media_type?: string
          media_url?: string | null
          text_style?: Json | null
          thumbnail_title?: string | null
          thumbnail_url?: string | null
          title?: string | null
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      product_reports: {
        Row: {
          created_at: string
          details: string | null
          id: string
          product_id: string
          reason: string
          reporter_id: string | null
          resolved_at: string | null
          resolved_by: string | null
          status: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          details?: string | null
          id?: string
          product_id: string
          reason: string
          reporter_id?: string | null
          resolved_at?: string | null
          resolved_by?: string | null
          status?: string
        }
        Update: {
          created_at?: string
          details?: string | null
          id?: string
          product_id?: string
          reason?: string
          reporter_id?: string | null
          resolved_at?: string | null
          resolved_by?: string | null
          status?: string
        }
        Relationships: []
      }
      profile_about: {
        Row: {
          age: number | null
          city: string | null
          country: string
          created_at: string
          dob: string
          education: string
          email: string
          email_private: boolean
          gender: string
          is_public: boolean
          languages: string
          living_in: string | null
          marital_status: string
          mobile: string
          mobile_private: boolean
          profession: string
          religion: string | null
          updated_at: string
          user_id: string
          user_name: string
          website: string
        }
        ComputedFields: never
        Insert: {
          age?: number | null
          city?: string | null
          country?: string
          created_at?: string
          dob?: string
          education?: string
          email?: string
          email_private?: boolean
          gender?: string
          is_public?: boolean
          languages?: string
          living_in?: string | null
          marital_status?: string
          mobile?: string
          mobile_private?: boolean
          profession?: string
          religion?: string | null
          updated_at?: string
          user_id: string
          user_name?: string
          website?: string
        }
        Update: {
          age?: number | null
          city?: string | null
          country?: string
          created_at?: string
          dob?: string
          education?: string
          email?: string
          email_private?: boolean
          gender?: string
          is_public?: boolean
          languages?: string
          living_in?: string | null
          marital_status?: string
          mobile?: string
          mobile_private?: boolean
          profession?: string
          religion?: string | null
          updated_at?: string
          user_id?: string
          user_name?: string
          website?: string
        }
        Relationships: []
      }
      profiles: {
        Row: {
          auto_flag_reason: string | null
          avatar_url: string | null
          bio: string | null
          cover_url: string | null
          created_at: string
          display_name: string | null
          hide_following: boolean
          id: string
          is_banned: boolean
          is_suspended: boolean
          is_verified: boolean
          location: string | null
          suspended_until: string | null
          updated_at: string
          username: string | null
          website: string | null
        }
        ComputedFields: never
        Insert: {
          auto_flag_reason?: string | null
          avatar_url?: string | null
          bio?: string | null
          cover_url?: string | null
          created_at?: string
          display_name?: string | null
          hide_following?: boolean
          id: string
          is_banned?: boolean
          is_suspended?: boolean
          is_verified?: boolean
          location?: string | null
          suspended_until?: string | null
          updated_at?: string
          username?: string | null
          website?: string | null
        }
        Update: {
          auto_flag_reason?: string | null
          avatar_url?: string | null
          bio?: string | null
          cover_url?: string | null
          created_at?: string
          display_name?: string | null
          hide_following?: boolean
          id?: string
          is_banned?: boolean
          is_suspended?: boolean
          is_verified?: boolean
          location?: string | null
          suspended_until?: string | null
          updated_at?: string
          username?: string | null
          website?: string | null
        }
        Relationships: []
      }
      push_tokens: {
        Row: {
          created_at: string
          id: string
          platform: string
          token: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          platform: string
          token: string
          updated_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          platform?: string
          token?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      suppressed_emails: {
        Row: {
          created_at: string
          email: string
          id: string
          metadata: Json | null
          reason: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          email: string
          id?: string
          metadata?: Json | null
          reason: string
        }
        Update: {
          created_at?: string
          email?: string
          id?: string
          metadata?: Json | null
          reason?: string
        }
        Relationships: []
      }
      user_blocks: {
        Row: {
          blocked_id: string
          blocker_id: string
          created_at: string
          id: string
        }
        ComputedFields: never
        Insert: {
          blocked_id: string
          blocker_id: string
          created_at?: string
          id?: string
        }
        Update: {
          blocked_id?: string
          blocker_id?: string
          created_at?: string
          id?: string
        }
        Relationships: []
      }
      user_roles: {
        Row: {
          created_at: string
          id: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          role?: Database["public"]["Enums"]["app_role"]
          user_id?: string
        }
        Relationships: []
      }
    }
    Views: {
      profile_about_public: {
        Row: {
          age: number | null
          city: string | null
          country: string | null
          created_at: string | null
          dob: string | null
          education: string | null
          email: string | null
          email_private: boolean | null
          gender: string | null
          is_public: boolean | null
          languages: string | null
          living_in: string | null
          marital_status: string | null
          mobile: string | null
          mobile_private: boolean | null
          profession: string | null
          religion: string | null
          updated_at: string | null
          user_id: string | null
          user_name: string | null
          website: string | null
        }
        ComputedFields: never
        Insert: {
          age?: number | null
          city?: string | null
          country?: string | null
          created_at?: string | null
          dob?: string | null
          education?: string | null
          email?: never
          email_private?: boolean | null
          gender?: string | null
          is_public?: boolean | null
          languages?: string | null
          living_in?: string | null
          marital_status?: string | null
          mobile?: never
          mobile_private?: boolean | null
          profession?: string | null
          religion?: string | null
          updated_at?: string | null
          user_id?: string | null
          user_name?: string | null
          website?: string | null
        }
        Update: {
          age?: number | null
          city?: string | null
          country?: string | null
          created_at?: string | null
          dob?: string | null
          education?: string | null
          email?: never
          email_private?: boolean | null
          gender?: string | null
          is_public?: boolean | null
          languages?: string | null
          living_in?: string | null
          marital_status?: string | null
          mobile?: never
          mobile_private?: boolean | null
          profession?: string | null
          religion?: string | null
          updated_at?: string | null
          user_id?: string | null
          user_name?: string | null
          website?: string | null
        }
        Relationships: []
      }
    }
    Functions: {
      actor_is_staff: { Args: { _uid: string }; Returns: boolean }
      classify_risky_text: { Args: { _t: string }; Returns: string }
      coin_activate_profile_design: { Args: { _design: string }; Returns: Json }
      coin_admin_adjust: {
        Args: {
          _admin_id: string
          _amount: number
          _reason: string
          _user_id: string
        }
        Returns: {
          amount: number
          balance_after: number
          created_at: string
          created_by: string | null
          free_balance_after: number
          id: string
          kind: string
          purchased_balance_after: number
          reason: string
          reference: string | null
          user_id: string
        }
        SetofOptions: {
          from: "*"
          to: "coin_transactions"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      coin_admin_cancel_entitlement: {
        Args: { _admin_id: string; _entitlement_id: string; _reason: string }
        Returns: undefined
      }
      coin_admin_reject_referral: {
        Args: { _admin_id: string; _note: string; _referral_id: string }
        Returns: undefined
      }
      coin_admin_totals: {
        Args: Record<PropertyKey, never>
        Returns: {
          total_balance: number
          total_credited: number
          total_debited: number
          transactions: number
          wallets: number
        }[]
      }
      coin_buy_item: { Args: { _item: string }; Returns: Json }
      coin_buy_profile_design: { Args: { _design: string }; Returns: Json }
      coin_claim_daily_login: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      coin_claim_profile_completed: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      coin_member_overview: { Args: Record<PropertyKey, never>; Returns: Json }
      coin_member_overview_legacy: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      coin_member_profile_designs: {
        Args: Record<PropertyKey, never>
        Returns: {
          active: boolean
          asset_url: string
          cost: number
          description: string
          design_type: string
          id: string
          name: string
          owned: boolean
          preview_url: string
        }[]
      }
      coin_photo_rose_counts: {
        Args: { _post_ids: string[] }
        Returns: {
          post_id: string
          rose_count: number
        }[]
      }
      coin_play_apply_confirmed_refund: {
        Args: {
          _confirmed_by: string
          _pubsub_message_id: string
          _purchase_token_hash: string
        }
        Returns: Json
      }
      coin_play_credit_verified: {
        Args: {
          _order_id: string
          _package_id: string
          _product_id: string
          _purchase_token_hash: string
          _user_id: string
        }
        Returns: Json
      }
      coin_play_mark_consumed: {
        Args: { _purchase_token_hash: string }
        Returns: boolean
      }
      coin_profile_gifts: {
        Args: { _user_id: string }
        Returns: {
          icon: string
          item_name: string
          total: number
        }[]
      }
      coin_public_perks: {
        Args: Record<PropertyKey, never>
        Returns: {
          effect: string
          marriage_profile_id: string
          user_id: string
        }[]
      }
      coin_public_profile_designs: {
        Args: { _user_id: string }
        Returns: {
          asset_url: string
          design_type: string
          name: string
        }[]
      }
      coin_referral_attach: { Args: { _code: string }; Returns: Json }
      coin_send_gift: {
        Args: { _item: string; _recipient: string }
        Returns: Json
      }
      coin_send_gift_once: {
        Args: { _item: string; _recipient: string; _request_id: string }
        Returns: Json
      }
      coin_send_photo_rose: {
        Args: {
          _item: string
          _post: string
          _recipient: string
          _request_id: string
        }
        Returns: Json
      }
      creator_rewards_member_overview: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      delete_email: {
        Args: { message_id: number; queue_name: string }
        Returns: boolean
      }
      email_queue_dispatch: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      enqueue_email: {
        Args: { payload: Json; queue_name: string }
        Returns: number
      }
      get_post_like_counts: {
        Args: { post_ids: string[] }
        Returns: {
          like_count: number
          post_id: string
        }[]
      }
      get_public_marriage_profiles: {
        Args: { p_limit?: number }
        Returns: {
          age: number
          country: string
          display_name: string
          gender: string
          id: string
          photo_url: string
        }[]
      }
      move_to_dlq: {
        Args: {
          dlq_name: string
          message_id: number
          payload: Json
          source_queue: string
        }
        Returns: number
      }
      read_email_batch: {
        Args: { batch_size: number; queue_name: string; vt: number }
        Returns: {
          message: Json
          msg_id: number
          read_ct: number
        }[]
      }
      signup_profile_basics: {
        Args: { _meta: Json }
        Returns: {
          age: number
          country: string
          gender: string
        }[]
      }
    }
    Enums: {
      app_role: "user" | "moderator" | "admin"
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {
      app_role: ["user", "moderator", "admin"],
    },
  },
} as const
