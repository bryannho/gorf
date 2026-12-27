export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[];

export type Database = {
  graphql_public: {
    Tables: {
      [_ in never]: never;
    };
    Views: {
      [_ in never]: never;
    };
    Functions: {
      graphql: {
        Args: {
          extensions?: Json;
          operationName?: string;
          query?: string;
          variables?: Json;
        };
        Returns: Json;
      };
    };
    Enums: {
      [_ in never]: never;
    };
    CompositeTypes: {
      [_ in never]: never;
    };
  };
  public: {
    Tables: {
      blocks: {
        Row: {
          blocked_id: string;
          blocker_id: string;
          created_at: string;
        };
        ComputedFields: never;
        Insert: {
          blocked_id: string;
          blocker_id: string;
          created_at?: string;
        };
        Update: {
          blocked_id?: string;
          blocker_id?: string;
          created_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "blocks_blocked_id_fkey";
            columns: ["blocked_id"];
            isOneToOne: false;
            referencedRelation: "users";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "blocks_blocker_id_fkey";
            columns: ["blocker_id"];
            isOneToOne: false;
            referencedRelation: "users";
            referencedColumns: ["id"];
          },
        ];
      };
      course_elevations: {
        Row: {
          course_id: string;
          fetched_at: string;
          grid: NonNullable<Json>;
          source: string;
          status: string;
        };
        ComputedFields: never;
        Insert: {
          course_id: string;
          fetched_at?: string;
          grid: NonNullable<Json>;
          source?: string;
          status: string;
        };
        Update: {
          course_id?: string;
          fetched_at?: string;
          grid?: NonNullable<Json>;
          source?: string;
          status?: string;
        };
        Relationships: [
          {
            foreignKeyName: "course_elevations_course_id_fkey";
            columns: ["course_id"];
            isOneToOne: true;
            referencedRelation: "courses";
            referencedColumns: ["id"];
          },
        ];
      };
      course_geometry_fetches: {
        Row: {
          course_id: string;
          coverage: NonNullable<Json>;
          fetched_at: string;
          osm_course: string | null;
          status: string;
          warnings: NonNullable<Json>;
        };
        ComputedFields: never;
        Insert: {
          course_id: string;
          coverage?: NonNullable<Json>;
          fetched_at?: string;
          osm_course?: string | null;
          status: string;
          warnings?: NonNullable<Json>;
        };
        Update: {
          course_id?: string;
          coverage?: NonNullable<Json>;
          fetched_at?: string;
          osm_course?: string | null;
          status?: string;
          warnings?: NonNullable<Json>;
        };
        Relationships: [
          {
            foreignKeyName: "course_geometry_fetches_course_id_fkey";
            columns: ["course_id"];
            isOneToOne: true;
            referencedRelation: "courses";
            referencedColumns: ["id"];
          },
        ];
      };
      course_green_elevations: {
        Row: {
          course_id: string;
          fetched_at: string;
          greens: NonNullable<Json>;
          source: string;
          status: string;
        };
        ComputedFields: never;
        Insert: {
          course_id: string;
          fetched_at?: string;
          greens: NonNullable<Json>;
          source?: string;
          status: string;
        };
        Update: {
          course_id?: string;
          fetched_at?: string;
          greens?: NonNullable<Json>;
          source?: string;
          status?: string;
        };
        Relationships: [
          {
            foreignKeyName: "course_green_elevations_course_id_fkey";
            columns: ["course_id"];
            isOneToOne: true;
            referencedRelation: "courses";
            referencedColumns: ["id"];
          },
        ];
      };
      course_hole_features: {
        Row: {
          course_id: string;
          external_id: string | null;
          fetched_at: string;
          geometry: NonNullable<Json>;
          hole_number: number;
          id: string;
          kind: Database["public"]["Enums"]["course_feature_kind"];
          properties: NonNullable<Json>;
          source: string;
        };
        ComputedFields: never;
        Insert: {
          course_id: string;
          external_id?: string | null;
          fetched_at?: string;
          geometry: NonNullable<Json>;
          hole_number: number;
          id?: string;
          kind: Database["public"]["Enums"]["course_feature_kind"];
          properties?: NonNullable<Json>;
          source?: string;
        };
        Update: {
          course_id?: string;
          external_id?: string | null;
          fetched_at?: string;
          geometry?: NonNullable<Json>;
          hole_number?: number;
          id?: string;
          kind?: Database["public"]["Enums"]["course_feature_kind"];
          properties?: NonNullable<Json>;
          source?: string;
        };
        Relationships: [
          {
            foreignKeyName: "course_hole_features_course_id_fkey";
            columns: ["course_id"];
            isOneToOne: false;
            referencedRelation: "courses";
            referencedColumns: ["id"];
          },
        ];
      };
      course_search_cache: {
        Row: {
          fetched_at: string;
          hit_count: number;
          query: string;
        };
        ComputedFields: never;
        Insert: {
          fetched_at?: string;
          hit_count?: number;
          query: string;
        };
        Update: {
          fetched_at?: string;
          hit_count?: number;
          query?: string;
        };
        Relationships: [];
      };
      courses: {
        Row: {
          city: string | null;
          country: string | null;
          created_at: string;
          created_by: string | null;
          external_id: string | null;
          facility_name: string | null;
          id: string;
          latitude: number | null;
          longitude: number | null;
          name: string;
          source: string;
          state: string | null;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          city?: string | null;
          country?: string | null;
          created_at?: string;
          created_by?: string | null;
          external_id?: string | null;
          facility_name?: string | null;
          id?: string;
          latitude?: number | null;
          longitude?: number | null;
          name: string;
          source?: string;
          state?: string | null;
          updated_at?: string;
        };
        Update: {
          city?: string | null;
          country?: string | null;
          created_at?: string;
          created_by?: string | null;
          external_id?: string | null;
          facility_name?: string | null;
          id?: string;
          latitude?: number | null;
          longitude?: number | null;
          name?: string;
          source?: string;
          state?: string | null;
          updated_at?: string;
        };
        Relationships: [];
      };
      friendships: {
        Row: {
          accepted_at: string | null;
          addressee_id: string;
          created_at: string;
          requester_id: string;
          status: Database["public"]["Enums"]["friendship_status"];
        };
        ComputedFields: never;
        Insert: {
          accepted_at?: string | null;
          addressee_id: string;
          created_at?: string;
          requester_id: string;
          status?: Database["public"]["Enums"]["friendship_status"];
        };
        Update: {
          accepted_at?: string | null;
          addressee_id?: string;
          created_at?: string;
          requester_id?: string;
          status?: Database["public"]["Enums"]["friendship_status"];
        };
        Relationships: [
          {
            foreignKeyName: "friendships_addressee_id_fkey";
            columns: ["addressee_id"];
            isOneToOne: false;
            referencedRelation: "users";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "friendships_requester_id_fkey";
            columns: ["requester_id"];
            isOneToOne: false;
            referencedRelation: "users";
            referencedColumns: ["id"];
          },
        ];
      };
      green_marks: {
        Row: {
          accuracy_m: number;
          course_id: string;
          created_at: string;
          hole_number: number;
          id: string;
          lat: number;
          lng: number;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          accuracy_m: number;
          course_id: string;
          created_at?: string;
          hole_number: number;
          id?: string;
          lat: number;
          lng: number;
          user_id: string;
        };
        Update: {
          accuracy_m?: number;
          course_id?: string;
          created_at?: string;
          hole_number?: number;
          id?: string;
          lat?: number;
          lng?: number;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "green_marks_course_id_fkey";
            columns: ["course_id"];
            isOneToOne: false;
            referencedRelation: "courses";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "green_marks_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "users";
            referencedColumns: ["id"];
          },
        ];
      };
      group_guests: {
        Row: {
          added_by: string | null;
          claim_token: string;
          claimed_by: string | null;
          claimed_round_id: string | null;
          created_at: string;
          group_id: string;
          id: string;
          name: string;
        };
        ComputedFields: never;
        Insert: {
          added_by?: string | null;
          claim_token?: string;
          claimed_by?: string | null;
          claimed_round_id?: string | null;
          created_at?: string;
          group_id: string;
          id?: string;
          name: string;
        };
        Update: {
          added_by?: string | null;
          claim_token?: string;
          claimed_by?: string | null;
          claimed_round_id?: string | null;
          created_at?: string;
          group_id?: string;
          id?: string;
          name?: string;
        };
        Relationships: [
          {
            foreignKeyName: "group_guests_added_by_fkey";
            columns: ["added_by"];
            isOneToOne: false;
            referencedRelation: "users";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "group_guests_claimed_by_fkey";
            columns: ["claimed_by"];
            isOneToOne: false;
            referencedRelation: "users";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "group_guests_claimed_round_id_fkey";
            columns: ["claimed_round_id"];
            isOneToOne: false;
            referencedRelation: "rounds";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "group_guests_claimed_round_id_fkey";
            columns: ["claimed_round_id"];
            isOneToOne: false;
            referencedRelation: "v_round_summary";
            referencedColumns: ["round_id"];
          },
          {
            foreignKeyName: "group_guests_group_id_fkey";
            columns: ["group_id"];
            isOneToOne: false;
            referencedRelation: "round_groups";
            referencedColumns: ["id"];
          },
        ];
      };
      group_invites: {
        Row: {
          created_at: string;
          group_id: string;
          id: string;
          invitee_id: string;
          inviter_id: string | null;
          notified_at: string | null;
          status: Database["public"]["Enums"]["invite_status"];
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          group_id: string;
          id?: string;
          invitee_id: string;
          inviter_id?: string | null;
          notified_at?: string | null;
          status?: Database["public"]["Enums"]["invite_status"];
        };
        Update: {
          created_at?: string;
          group_id?: string;
          id?: string;
          invitee_id?: string;
          inviter_id?: string | null;
          notified_at?: string | null;
          status?: Database["public"]["Enums"]["invite_status"];
        };
        Relationships: [
          {
            foreignKeyName: "group_invites_group_id_fkey";
            columns: ["group_id"];
            isOneToOne: false;
            referencedRelation: "round_groups";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "group_invites_invitee_id_fkey";
            columns: ["invitee_id"];
            isOneToOne: false;
            referencedRelation: "users";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "group_invites_inviter_id_fkey";
            columns: ["inviter_id"];
            isOneToOne: false;
            referencedRelation: "users";
            referencedColumns: ["id"];
          },
        ];
      };
      guest_hole_scores: {
        Row: {
          guest_id: string;
          hole_number: number;
          strokes: number;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          guest_id: string;
          hole_number: number;
          strokes: number;
          updated_at?: string;
        };
        Update: {
          guest_id?: string;
          hole_number?: number;
          strokes?: number;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "guest_hole_scores_guest_id_fkey";
            columns: ["guest_id"];
            isOneToOne: false;
            referencedRelation: "group_guests";
            referencedColumns: ["id"];
          },
        ];
      };
      hole_miss_reasons: {
        Row: {
          reason: Database["public"]["Enums"]["miss_reason"];
          round_hole_id: string;
        };
        ComputedFields: never;
        Insert: {
          reason: Database["public"]["Enums"]["miss_reason"];
          round_hole_id: string;
        };
        Update: {
          reason?: Database["public"]["Enums"]["miss_reason"];
          round_hole_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "hole_miss_reasons_round_hole_id_fkey";
            columns: ["round_hole_id"];
            isOneToOne: true;
            referencedRelation: "round_holes";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "hole_miss_reasons_round_hole_id_fkey";
            columns: ["round_hole_id"];
            isOneToOne: true;
            referencedRelation: "v_hole_outcomes";
            referencedColumns: ["round_hole_id"];
          },
        ];
      };
      join_attempts: {
        Row: {
          attempted_at: string;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          attempted_at?: string;
          user_id: string;
        };
        Update: {
          attempted_at?: string;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "join_attempts_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "users";
            referencedColumns: ["id"];
          },
        ];
      };
      push_tokens: {
        Row: {
          platform: string;
          token: string;
          updated_at: string;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          platform: string;
          token: string;
          updated_at?: string;
          user_id: string;
        };
        Update: {
          platform?: string;
          token?: string;
          updated_at?: string;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "push_tokens_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "users";
            referencedColumns: ["id"];
          },
        ];
      };
      reports: {
        Row: {
          created_at: string;
          details: string | null;
          id: string;
          reason: Database["public"]["Enums"]["report_reason"];
          reported_id: string;
          reported_username: string | null;
          reporter_id: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          details?: string | null;
          id?: string;
          reason: Database["public"]["Enums"]["report_reason"];
          reported_id: string;
          reported_username?: string | null;
          reporter_id: string;
        };
        Update: {
          created_at?: string;
          details?: string | null;
          id?: string;
          reason?: Database["public"]["Enums"]["report_reason"];
          reported_id?: string;
          reported_username?: string | null;
          reporter_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "reports_reported_id_fkey";
            columns: ["reported_id"];
            isOneToOne: false;
            referencedRelation: "users";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "reports_reporter_id_fkey";
            columns: ["reporter_id"];
            isOneToOne: false;
            referencedRelation: "users";
            referencedColumns: ["id"];
          },
        ];
      };
      round_groups: {
        Row: {
          course_id: string | null;
          created_at: string;
          created_by: string | null;
          ended_at: string | null;
          id: string;
          join_code: string;
          group_is_open: boolean | null;
        };
        ComputedFields: "group_is_open";
        Insert: {
          course_id?: string | null;
          created_at?: string;
          created_by?: string | null;
          ended_at?: string | null;
          id?: string;
          join_code: string;
        };
        Update: {
          course_id?: string | null;
          created_at?: string;
          created_by?: string | null;
          ended_at?: string | null;
          id?: string;
          join_code?: string;
        };
        Relationships: [
          {
            foreignKeyName: "round_groups_course_id_fkey";
            columns: ["course_id"];
            isOneToOne: false;
            referencedRelation: "courses";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "round_groups_created_by_fkey";
            columns: ["created_by"];
            isOneToOne: false;
            referencedRelation: "users";
            referencedColumns: ["id"];
          },
        ];
      };
      round_holes: {
        Row: {
          created_at: string;
          green_lat: number | null;
          green_lng: number | null;
          handicap: number | null;
          hole_number: number;
          id: string;
          par: number;
          putts: number | null;
          round_id: string;
          score: number | null;
          tee_set_hole_id: string | null;
          tracking_mode: Database["public"]["Enums"]["hole_tracking"];
          updated_at: string;
          yardage: number | null;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          green_lat?: number | null;
          green_lng?: number | null;
          handicap?: number | null;
          hole_number: number;
          id?: string;
          par: number;
          putts?: number | null;
          round_id: string;
          score?: number | null;
          tee_set_hole_id?: string | null;
          tracking_mode?: Database["public"]["Enums"]["hole_tracking"];
          updated_at?: string;
          yardage?: number | null;
        };
        Update: {
          created_at?: string;
          green_lat?: number | null;
          green_lng?: number | null;
          handicap?: number | null;
          hole_number?: number;
          id?: string;
          par?: number;
          putts?: number | null;
          round_id?: string;
          score?: number | null;
          tee_set_hole_id?: string | null;
          tracking_mode?: Database["public"]["Enums"]["hole_tracking"];
          updated_at?: string;
          yardage?: number | null;
        };
        Relationships: [
          {
            foreignKeyName: "round_holes_round_id_fkey";
            columns: ["round_id"];
            isOneToOne: false;
            referencedRelation: "rounds";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "round_holes_round_id_fkey";
            columns: ["round_id"];
            isOneToOne: false;
            referencedRelation: "v_round_summary";
            referencedColumns: ["round_id"];
          },
          {
            foreignKeyName: "round_holes_tee_set_hole_id_fkey";
            columns: ["tee_set_hole_id"];
            isOneToOne: false;
            referencedRelation: "tee_set_holes";
            referencedColumns: ["id"];
          },
        ];
      };
      rounds: {
        Row: {
          course_id: string | null;
          course_name: string;
          created_at: string;
          group_id: string | null;
          hole_count: number;
          id: string;
          notes: string | null;
          played_at: string;
          starting_nine: Database["public"]["Enums"]["nine"] | null;
          status: Database["public"]["Enums"]["round_status"];
          tee_set_id: string | null;
          tee_set_name: string;
          updated_at: string;
          user_id: string;
          visibility: Database["public"]["Enums"]["round_visibility"];
        };
        ComputedFields: never;
        Insert: {
          course_id?: string | null;
          course_name: string;
          created_at?: string;
          group_id?: string | null;
          hole_count?: number;
          id?: string;
          notes?: string | null;
          played_at?: string;
          starting_nine?: Database["public"]["Enums"]["nine"] | null;
          status?: Database["public"]["Enums"]["round_status"];
          tee_set_id?: string | null;
          tee_set_name: string;
          updated_at?: string;
          user_id: string;
          visibility?: Database["public"]["Enums"]["round_visibility"];
        };
        Update: {
          course_id?: string | null;
          course_name?: string;
          created_at?: string;
          group_id?: string | null;
          hole_count?: number;
          id?: string;
          notes?: string | null;
          played_at?: string;
          starting_nine?: Database["public"]["Enums"]["nine"] | null;
          status?: Database["public"]["Enums"]["round_status"];
          tee_set_id?: string | null;
          tee_set_name?: string;
          updated_at?: string;
          user_id?: string;
          visibility?: Database["public"]["Enums"]["round_visibility"];
        };
        Relationships: [
          {
            foreignKeyName: "rounds_course_id_fkey";
            columns: ["course_id"];
            isOneToOne: false;
            referencedRelation: "courses";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "rounds_group_id_fkey";
            columns: ["group_id"];
            isOneToOne: false;
            referencedRelation: "round_groups";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "rounds_tee_set_id_fkey";
            columns: ["tee_set_id"];
            isOneToOne: false;
            referencedRelation: "tee_sets";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "rounds_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "users";
            referencedColumns: ["id"];
          },
        ];
      };
      shots: {
        Row: {
          approach_result:
            Database["public"]["Enums"]["approach_result"] | null;
          club: Database["public"]["Enums"]["club"] | null;
          created_at: string;
          decision_error: boolean | null;
          drive_direction:
            Database["public"]["Enums"]["drive_direction"] | null;
          drive_quality: Database["public"]["Enums"]["drive_quality"] | null;
          execution_error: boolean | null;
          fairway: boolean | null;
          gir_opportunity: boolean | null;
          id: string;
          made: boolean | null;
          penalty_strokes: number;
          playable: boolean | null;
          proximity_feet: number | null;
          purpose: Database["public"]["Enums"]["shot_purpose"];
          putt_bucket: Database["public"]["Enums"]["putt_bucket"] | null;
          putt_distance_feet: number | null;
          round_hole_id: string;
          short_game_type:
            Database["public"]["Enums"]["short_game_type"] | null;
          shot_number: number;
          start_accuracy_m: number | null;
          start_lat: number | null;
          start_lng: number | null;
          start_source: Database["public"]["Enums"]["position_source"] | null;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          approach_result?:
            Database["public"]["Enums"]["approach_result"] | null;
          club?: Database["public"]["Enums"]["club"] | null;
          created_at?: string;
          decision_error?: boolean | null;
          drive_direction?:
            Database["public"]["Enums"]["drive_direction"] | null;
          drive_quality?: Database["public"]["Enums"]["drive_quality"] | null;
          execution_error?: boolean | null;
          fairway?: boolean | null;
          gir_opportunity?: boolean | null;
          id: string;
          made?: boolean | null;
          penalty_strokes?: number;
          playable?: boolean | null;
          proximity_feet?: number | null;
          purpose: Database["public"]["Enums"]["shot_purpose"];
          putt_bucket?: Database["public"]["Enums"]["putt_bucket"] | null;
          putt_distance_feet?: number | null;
          round_hole_id: string;
          short_game_type?:
            Database["public"]["Enums"]["short_game_type"] | null;
          shot_number: number;
          start_accuracy_m?: number | null;
          start_lat?: number | null;
          start_lng?: number | null;
          start_source?: Database["public"]["Enums"]["position_source"] | null;
          updated_at?: string;
        };
        Update: {
          approach_result?:
            Database["public"]["Enums"]["approach_result"] | null;
          club?: Database["public"]["Enums"]["club"] | null;
          created_at?: string;
          decision_error?: boolean | null;
          drive_direction?:
            Database["public"]["Enums"]["drive_direction"] | null;
          drive_quality?: Database["public"]["Enums"]["drive_quality"] | null;
          execution_error?: boolean | null;
          fairway?: boolean | null;
          gir_opportunity?: boolean | null;
          id?: string;
          made?: boolean | null;
          penalty_strokes?: number;
          playable?: boolean | null;
          proximity_feet?: number | null;
          purpose?: Database["public"]["Enums"]["shot_purpose"];
          putt_bucket?: Database["public"]["Enums"]["putt_bucket"] | null;
          putt_distance_feet?: number | null;
          round_hole_id?: string;
          short_game_type?:
            Database["public"]["Enums"]["short_game_type"] | null;
          shot_number?: number;
          start_accuracy_m?: number | null;
          start_lat?: number | null;
          start_lng?: number | null;
          start_source?: Database["public"]["Enums"]["position_source"] | null;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "shots_round_hole_id_fkey";
            columns: ["round_hole_id"];
            isOneToOne: false;
            referencedRelation: "round_holes";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "shots_round_hole_id_fkey";
            columns: ["round_hole_id"];
            isOneToOne: false;
            referencedRelation: "v_hole_outcomes";
            referencedColumns: ["round_hole_id"];
          },
        ];
      };
      tee_set_holes: {
        Row: {
          handicap: number | null;
          hole_number: number;
          id: string;
          par: number;
          tee_set_id: string;
          yardage: number | null;
        };
        ComputedFields: never;
        Insert: {
          handicap?: number | null;
          hole_number: number;
          id?: string;
          par: number;
          tee_set_id: string;
          yardage?: number | null;
        };
        Update: {
          handicap?: number | null;
          hole_number?: number;
          id?: string;
          par?: number;
          tee_set_id?: string;
          yardage?: number | null;
        };
        Relationships: [
          {
            foreignKeyName: "tee_set_holes_tee_set_id_fkey";
            columns: ["tee_set_id"];
            isOneToOne: false;
            referencedRelation: "tee_sets";
            referencedColumns: ["id"];
          },
        ];
      };
      tee_sets: {
        Row: {
          color: string | null;
          course_id: string;
          course_rating: number | null;
          created_at: string;
          external_id: string | null;
          gender: string;
          hole_count: number;
          id: string;
          name: string;
          par: number | null;
          slope_rating: number | null;
          yardage: number | null;
        };
        ComputedFields: never;
        Insert: {
          color?: string | null;
          course_id: string;
          course_rating?: number | null;
          created_at?: string;
          external_id?: string | null;
          gender?: string;
          hole_count?: number;
          id?: string;
          name: string;
          par?: number | null;
          slope_rating?: number | null;
          yardage?: number | null;
        };
        Update: {
          color?: string | null;
          course_id?: string;
          course_rating?: number | null;
          created_at?: string;
          external_id?: string | null;
          gender?: string;
          hole_count?: number;
          id?: string;
          name?: string;
          par?: number | null;
          slope_rating?: number | null;
          yardage?: number | null;
        };
        Relationships: [
          {
            foreignKeyName: "tee_sets_course_id_fkey";
            columns: ["course_id"];
            isOneToOne: false;
            referencedRelation: "courses";
            referencedColumns: ["id"];
          },
        ];
      };
      user_clubs: {
        Row: {
          carry_yards: number | null;
          club: Database["public"]["Enums"]["club"];
          created_at: string;
          id: string;
          label: string | null;
          sort_order: number;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          carry_yards?: number | null;
          club: Database["public"]["Enums"]["club"];
          created_at?: string;
          id?: string;
          label?: string | null;
          sort_order?: number;
          user_id: string;
        };
        Update: {
          carry_yards?: number | null;
          club?: Database["public"]["Enums"]["club"];
          created_at?: string;
          id?: string;
          label?: string | null;
          sort_order?: number;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "user_clubs_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "users";
            referencedColumns: ["id"];
          },
        ];
      };
      users: {
        Row: {
          created_at: string;
          default_round_visibility: Database["public"]["Enums"]["round_visibility"];
          email: string;
          id: string;
          name: string | null;
          updated_at: string;
          username: string | null;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          default_round_visibility?: Database["public"]["Enums"]["round_visibility"];
          email: string;
          id: string;
          name?: string | null;
          updated_at?: string;
          username?: string | null;
        };
        Update: {
          created_at?: string;
          default_round_visibility?: Database["public"]["Enums"]["round_visibility"];
          email?: string;
          id?: string;
          name?: string | null;
          updated_at?: string;
          username?: string | null;
        };
        Relationships: [];
      };
    };
    Views: {
      v_hole_outcomes: {
        Row: {
          course_id: string | null;
          gir_opportunity: boolean;
          green_strokes: number | null;
          has_penalty: boolean | null;
          hole_count: number;
          hole_number: number;
          is_birdie: boolean | null;
          is_bogey: boolean | null;
          is_double_plus: boolean | null;
          is_eagle_or_better: boolean | null;
          is_gir: boolean | null;
          is_par: boolean | null;
          miss_reason: Database["public"]["Enums"]["miss_reason"] | null;
          one_putt: boolean | null;
          over_par_cause: Database["public"]["Enums"]["over_par_cause"] | null;
          par: number;
          penalties: number;
          played_at: string;
          putts: number | null;
          regulation_cell:
            Database["public"]["Enums"]["approach_result"] | null;
          regulation_club: Database["public"]["Enums"]["club"] | null;
          regulation_proximity_feet: number | null;
          regulation_shot_id: string | null;
          round_hole_id: string;
          round_id: string;
          score: number | null;
          shot_count: number;
          status: Database["public"]["Enums"]["round_status"];
          tee_direction: Database["public"]["Enums"]["drive_direction"] | null;
          tee_quality: Database["public"]["Enums"]["drive_quality"] | null;
          tee_set_id: string | null;
          three_putt: boolean | null;
          to_par: number | null;
          tracking_mode: Database["public"]["Enums"]["hole_tracking"];
          ud_opportunity: boolean | null;
          ud_success: boolean;
          user_id: string;
        };
        ComputedFields: never;
        Relationships: [
          {
            foreignKeyName: "round_holes_round_id_fkey";
            columns: ["round_id"];
            isOneToOne: false;
            referencedRelation: "rounds";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "round_holes_round_id_fkey";
            columns: ["round_id"];
            isOneToOne: false;
            referencedRelation: "v_round_summary";
            referencedColumns: ["round_id"];
          },
          {
            foreignKeyName: "rounds_course_id_fkey";
            columns: ["course_id"];
            isOneToOne: false;
            referencedRelation: "courses";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "rounds_tee_set_id_fkey";
            columns: ["tee_set_id"];
            isOneToOne: false;
            referencedRelation: "tee_sets";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "rounds_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "users";
            referencedColumns: ["id"];
          },
        ];
      };
      v_round_summary: {
        Row: {
          approaches: number | null;
          course_id: string | null;
          course_name: string;
          fairway_attempts: number | null;
          fairways_hit: number | null;
          greens_in_regulation: number | null;
          hole_count: number;
          holes_scored: number | null;
          played_at: string;
          putt_holes: number | null;
          putts_to_18: number | null;
          regulation_holes: number | null;
          round_id: string;
          score_to_18: number | null;
          starting_nine: Database["public"]["Enums"]["nine"] | null;
          status: Database["public"]["Enums"]["round_status"];
          tee_set_id: string | null;
          tee_set_name: string;
          tee_shots: number | null;
          to_par: number | null;
          to_par_to_18: number | null;
          total_par: number | null;
          total_putts: number | null;
          total_score: number | null;
          user_id: string;
        };
        ComputedFields: never;
        Relationships: [
          {
            foreignKeyName: "rounds_course_id_fkey";
            columns: ["course_id"];
            isOneToOne: false;
            referencedRelation: "courses";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "rounds_tee_set_id_fkey";
            columns: ["tee_set_id"];
            isOneToOne: false;
            referencedRelation: "tee_sets";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "rounds_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "users";
            referencedColumns: ["id"];
          },
        ];
      };
      v_shot_positions: {
        Row: {
          club: Database["public"]["Enums"]["club"] | null;
          course_id: string | null;
          distance_to_green_yards: number | null;
          green_lat: number | null;
          green_lng: number | null;
          hole_number: number;
          next_lat: number | null;
          next_lng: number | null;
          next_shot_id: string | null;
          next_source: Database["public"]["Enums"]["position_source"] | null;
          par: number;
          penalty_strokes: number;
          played_at: string;
          proximity_feet: number | null;
          purpose: Database["public"]["Enums"]["shot_purpose"];
          round_hole_id: string;
          round_id: string;
          shot_distance_yards: number | null;
          shot_id: string;
          shot_number: number;
          start_accuracy_m: number | null;
          start_lat: number | null;
          start_lng: number | null;
          start_source: Database["public"]["Enums"]["position_source"] | null;
          status: Database["public"]["Enums"]["round_status"];
          tee_set_id: string | null;
          tracking_mode: Database["public"]["Enums"]["hole_tracking"];
          user_id: string;
        };
        ComputedFields: never;
        Relationships: [
          {
            foreignKeyName: "round_holes_round_id_fkey";
            columns: ["round_id"];
            isOneToOne: false;
            referencedRelation: "rounds";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "round_holes_round_id_fkey";
            columns: ["round_id"];
            isOneToOne: false;
            referencedRelation: "v_round_summary";
            referencedColumns: ["round_id"];
          },
          {
            foreignKeyName: "rounds_course_id_fkey";
            columns: ["course_id"];
            isOneToOne: false;
            referencedRelation: "courses";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "rounds_tee_set_id_fkey";
            columns: ["tee_set_id"];
            isOneToOne: false;
            referencedRelation: "tee_sets";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "rounds_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "users";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "shots_round_hole_id_fkey";
            columns: ["round_hole_id"];
            isOneToOne: false;
            referencedRelation: "round_holes";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "shots_round_hole_id_fkey";
            columns: ["round_hole_id"];
            isOneToOne: false;
            referencedRelation: "v_hole_outcomes";
            referencedColumns: ["round_hole_id"];
          },
        ];
      };
      v_shots_enriched: {
        Row: {
          approach_result:
            Database["public"]["Enums"]["approach_result"] | null;
          club: Database["public"]["Enums"]["club"] | null;
          course_id: string | null;
          course_name: string;
          decision_error: boolean | null;
          drive_direction:
            Database["public"]["Enums"]["drive_direction"] | null;
          drive_quality: Database["public"]["Enums"]["drive_quality"] | null;
          execution_error: boolean | null;
          fairway: boolean | null;
          gir_opportunity: boolean | null;
          hole_count: number;
          hole_number: number;
          is_gir: boolean;
          is_regulation_approach: boolean;
          made: boolean | null;
          miss_left: boolean;
          miss_long: boolean;
          miss_right: boolean;
          miss_short: boolean;
          par: number;
          penalty_strokes: number;
          playable: boolean | null;
          played_at: string;
          proximity_feet: number | null;
          purpose: Database["public"]["Enums"]["shot_purpose"];
          putt_bucket: Database["public"]["Enums"]["putt_bucket"] | null;
          putt_distance_feet: number | null;
          round_hole_id: string;
          round_id: string;
          short_game_type:
            Database["public"]["Enums"]["short_game_type"] | null;
          shot_id: string;
          shot_number: number;
          status: Database["public"]["Enums"]["round_status"];
          strokes_used: number | null;
          tee_set_id: string | null;
          tee_set_name: string;
          tracking_mode: Database["public"]["Enums"]["hole_tracking"];
          user_id: string;
        };
        ComputedFields: never;
        Relationships: [
          {
            foreignKeyName: "round_holes_round_id_fkey";
            columns: ["round_id"];
            isOneToOne: false;
            referencedRelation: "rounds";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "round_holes_round_id_fkey";
            columns: ["round_id"];
            isOneToOne: false;
            referencedRelation: "v_round_summary";
            referencedColumns: ["round_id"];
          },
          {
            foreignKeyName: "rounds_course_id_fkey";
            columns: ["course_id"];
            isOneToOne: false;
            referencedRelation: "courses";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "rounds_tee_set_id_fkey";
            columns: ["tee_set_id"];
            isOneToOne: false;
            referencedRelation: "tee_sets";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "rounds_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "users";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "shots_round_hole_id_fkey";
            columns: ["round_hole_id"];
            isOneToOne: false;
            referencedRelation: "round_holes";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "shots_round_hole_id_fkey";
            columns: ["round_hole_id"];
            isOneToOne: false;
            referencedRelation: "v_hole_outcomes";
            referencedColumns: ["round_hole_id"];
          },
        ];
      };
    };
    Functions: {
      add_guest: {
        Args: { p_group_id: string; p_name: string };
        Returns: string;
      };
      answer_invite: {
        Args: { p_accept: boolean; p_invite_id: string; p_round_id?: string };
        Returns: string;
      };
      approach_by_club: {
        Args: {
          p_course_id?: string;
          p_from?: string;
          p_last_n?: number;
          p_tee_set_id?: string;
          p_to?: string;
        };
        Returns: Json;
      };
      approach_by_distance: {
        Args: {
          p_course_id?: string;
          p_from?: string;
          p_last_n?: number;
          p_tee_set_id?: string;
          p_to?: string;
        };
        Returns: Json;
      };
      approach_distance_bucket_of: {
        Args: { p_yards: number };
        Returns: Database["public"]["Enums"]["approach_distance_bucket"];
      };
      approach_matrix: {
        Args: {
          p_course_id?: string;
          p_from?: string;
          p_last_n?: number;
          p_tee_set_id?: string;
          p_to?: string;
        };
        Returns: Json;
      };
      are_friends: { Args: { p_a: string; p_b: string }; Returns: boolean };
      block_user: { Args: { p_user_id: string }; Returns: undefined };
      can_view_guest: { Args: { p_guest_id: string }; Returns: boolean };
      can_view_round: { Args: { p_round_id: string }; Returns: boolean };
      check_join_attempts: {
        Args: Record<PropertyKey, never>;
        Returns: undefined;
      };
      claim_guest_round: { Args: { p_claim_token: string }; Returns: string };
      claim_invite_notifications: {
        Args: { p_caller: string; p_group_id: string };
        Returns: {
          course_name: string;
          invite_id: string;
          invitee_id: string;
          inviter_label: string;
          tokens: string[];
        }[];
      };
      club_distances: {
        Args: {
          p_course_id?: string;
          p_from?: string;
          p_last_n?: number;
          p_tee_set_id?: string;
          p_to?: string;
        };
        Returns: Json;
      };
      complete_round: { Args: { p_round_id: string }; Returns: undefined };
      create_group: {
        Args: { p_round_id: string };
        Returns: {
          group_id: string;
          join_code: string;
        }[];
      };
      create_manual_course: {
        Args: {
          p_city: string;
          p_holes: Json;
          p_name: string;
          p_state: string;
          p_tee_set_name: string;
        };
        Returns: string;
      };
      default_club_bag: {
        Args: Record<PropertyKey, never>;
        Returns: {
          club: Database["public"]["Enums"]["club"];
          sort_order: number;
        }[];
      };
      delete_account: { Args: Record<PropertyKey, never>; Returns: undefined };
      distance_m: {
        Args: {
          p_lat1: number;
          p_lat2: number;
          p_lng1: number;
          p_lng2: number;
        };
        Returns: number;
      };
      distance_yards: {
        Args: {
          p_lat1: number;
          p_lat2: number;
          p_lng1: number;
          p_lng2: number;
        };
        Returns: number;
      };
      drop_push_token: { Args: { p_token: string }; Returns: undefined };
      friend_summary: { Args: { p_user_id: string }; Returns: Json };
      green_centres: {
        Args: { p_course_id: string };
        Returns: {
          golfers: number;
          hole_number: number;
          lat: number;
          lng: number;
          marks: number;
          source: string;
        }[];
      };
      group_is_open: {
        Args: {
          p_group: Omit<
            Database["public"]["Tables"]["round_groups"]["Row"],
            Database["public"]["Tables"]["round_groups"]["ComputedFields"]
          >;
        };
        Returns: boolean;
      };
      group_join_window: { Args: Record<PropertyKey, never>; Returns: string };
      group_max_guests: { Args: Record<PropertyKey, never>; Returns: number };
      group_max_members: { Args: Record<PropertyKey, never>; Returns: number };
      group_scorecard: { Args: { p_group_id: string }; Returns: Json };
      group_seats_taken: { Args: { p_group_id: string }; Returns: number };
      in_group: { Args: { p_group_id: string }; Returns: boolean };
      invite_candidates: {
        Args: { p_group_id?: string };
        Returns: {
          in_group: boolean;
          invite_status: Database["public"]["Enums"]["invite_status"];
          last_played_with: string;
          name: string;
          thru: number;
          user_id: string;
          username: string;
        }[];
      };
      invite_to_group: {
        Args: { p_group_id: string; p_invitee_ids: string[] };
        Returns: number;
      };
      is_blocked_between: {
        Args: { p_a: string; p_b: string };
        Returns: boolean;
      };
      is_group_member: {
        Args: { p_group_id: string; p_user_id: string };
        Returns: boolean;
      };
      is_username_allowed: { Args: { p_username: string }; Returns: boolean };
      join_attempt_limit: { Args: Record<PropertyKey, never>; Returns: number };
      join_group: {
        Args: { p_code: string; p_round_id: string };
        Returns: string;
      };
      leave_group: { Args: { p_round_id: string }; Returns: undefined };
      list_blocked: {
        Args: Record<PropertyKey, never>;
        Returns: {
          blocked_at: string;
          name: string;
          user_id: string;
          username: string;
        }[];
      };
      list_friends: {
        Args: Record<PropertyKey, never>;
        Returns: {
          name: string;
          since: string;
          state: string;
          user_id: string;
          username: string;
        }[];
      };
      matrix_cell_shots: {
        Args: {
          p_cell: Database["public"]["Enums"]["approach_result"];
          p_course_id?: string;
          p_from?: string;
          p_last_n?: number;
          p_limit?: number;
          p_tee_set_id?: string;
          p_to?: string;
        };
        Returns: Json;
      };
      miss_reason_summary: {
        Args: { p_reasons: Database["public"]["Enums"]["miss_reason"][] };
        Returns: Json;
      };
      my_invites: {
        Args: Record<PropertyKey, never>;
        Returns: {
          course_id: string;
          course_name: string;
          created_at: string;
          expires_at: string;
          group_id: string;
          invite_id: string;
          inviter_id: string;
          inviter_name: string;
          inviter_username: string;
          members: number;
        }[];
      };
      new_join_code: { Args: Record<PropertyKey, never>; Returns: string };
      open_group_for_code: { Args: { p_code: string }; Returns: string };
      owns_round: { Args: { p_round_id: string }; Returns: boolean };
      owns_round_hole: { Args: { p_round_hole_id: string }; Returns: boolean };
      peek_group: {
        Args: { p_code: string };
        Returns: {
          course_id: string;
          course_name: string;
          group_id: string;
          members: number;
        }[];
      };
      record_failed_join: {
        Args: Record<PropertyKey, never>;
        Returns: undefined;
      };
      register_push_token: {
        Args: { p_platform: string; p_token: string };
        Returns: undefined;
      };
      remove_friend: { Args: { p_user_id: string }; Returns: undefined };
      remove_guest: { Args: { p_guest_id: string }; Returns: undefined };
      report_user: {
        Args: {
          p_details?: string;
          p_reason: Database["public"]["Enums"]["report_reason"];
          p_user_id: string;
        };
        Returns: undefined;
      };
      reset_club_bag: {
        Args: Record<PropertyKey, never>;
        Returns: {
          carry_yards: number | null;
          club: Database["public"]["Enums"]["club"];
          created_at: string;
          id: string;
          label: string | null;
          sort_order: number;
          user_id: string;
        }[];
        SetofOptions: {
          from: "*";
          to: "user_clubs";
          isOneToOne: false;
          isSetofReturn: true;
        };
      };
      respond_friend_request: {
        Args: { p_accept: boolean; p_requester_id: string };
        Returns: undefined;
      };
      round_stats: { Args: { p_round_id: string }; Returns: Json };
      round_thru: { Args: { p_round_id: string }; Returns: number };
      score_trend: {
        Args: {
          p_course_id?: string;
          p_from?: string;
          p_last_n?: number;
          p_tee_set_id?: string;
          p_to?: string;
        };
        Returns: Json;
      };
      scores_guest: { Args: { p_guest_id: string }; Returns: boolean };
      search_golfers: {
        Args: { p_query: string };
        Returns: {
          name: string;
          state: string;
          user_id: string;
          username: string;
        }[];
      };
      select_rounds: {
        Args: {
          p_course_id?: string;
          p_from?: string;
          p_last_n?: number;
          p_tee_set_id?: string;
          p_to?: string;
        };
        Returns: string[];
      };
      send_friend_request: {
        Args: { p_username: string };
        Returns: Database["public"]["Enums"]["friendship_status"];
      };
      set_guest_score: {
        Args: { p_guest_id: string; p_hole_number: number; p_strokes: number };
        Returns: undefined;
      };
      set_round_hole_count: {
        Args: {
          p_hole_count: number;
          p_round_id: string;
          p_starting_nine?: Database["public"]["Enums"]["nine"];
        };
        Returns: undefined;
      };
      set_username: { Args: { p_username: string }; Returns: string };
      skip_unplayed_holes: { Args: { p_round_id: string }; Returns: number };
      start_round: {
        Args: {
          p_course_id: string;
          p_hole_count?: number;
          p_played_at?: string;
          p_starting_nine?: Database["public"]["Enums"]["nine"];
          p_tee_set_id: string;
        };
        Returns: string;
      };
      stat_metric: {
        Args: {
          p_attempts?: number;
          p_denominator: number;
          p_numerator: number;
          p_observations?: number;
        };
        Returns: Json;
      };
      stat_per_18: {
        Args: { p_count: number; p_holes: number };
        Returns: Json;
      };
      stats_approach: {
        Args: {
          p_course_id?: string;
          p_from?: string;
          p_last_n?: number;
          p_tee_set_id?: string;
          p_to?: string;
        };
        Returns: Json;
      };
      stats_drive_distance: {
        Args: {
          p_course_id?: string;
          p_from?: string;
          p_last_n?: number;
          p_tee_set_id?: string;
          p_to?: string;
        };
        Returns: Json;
      };
      stats_driving: {
        Args: {
          p_course_id?: string;
          p_from?: string;
          p_last_n?: number;
          p_tee_set_id?: string;
          p_to?: string;
        };
        Returns: Json;
      };
      stats_overview: {
        Args: {
          p_course_id?: string;
          p_from?: string;
          p_last_n?: number;
          p_tee_set_id?: string;
          p_to?: string;
        };
        Returns: Json;
      };
      stats_scoring: {
        Args: {
          p_course_id?: string;
          p_from?: string;
          p_last_n?: number;
          p_tee_set_id?: string;
          p_to?: string;
        };
        Returns: Json;
      };
      sync_round_hole: {
        Args: { p_hole: Json; p_round_id: string };
        Returns: Json;
      };
      unblock_user: { Args: { p_user_id: string }; Returns: undefined };
      unregister_push_token: { Args: { p_token: string }; Returns: undefined };
    };
    Enums: {
      approach_distance_bucket:
        "Y_UNDER_100" | "Y_100_150" | "Y_150_200" | "Y_200_PLUS";
      approach_result:
        | "LONG_LEFT"
        | "LONG"
        | "LONG_RIGHT"
        | "LEFT"
        | "GIR"
        | "RIGHT"
        | "SHORT_LEFT"
        | "SHORT"
        | "SHORT_RIGHT";
      club:
        | "DRIVER"
        | "WOOD_2"
        | "WOOD_3"
        | "WOOD_4"
        | "WOOD_5"
        | "WOOD_7"
        | "WOOD_9"
        | "HYBRID_2"
        | "HYBRID_3"
        | "HYBRID_4"
        | "HYBRID_5"
        | "HYBRID_6"
        | "IRON_1"
        | "IRON_2"
        | "IRON_3"
        | "IRON_4"
        | "IRON_5"
        | "IRON_6"
        | "IRON_7"
        | "IRON_8"
        | "IRON_9"
        | "PW"
        | "GW"
        | "SW"
        | "LW"
        | "WEDGE_48"
        | "WEDGE_50"
        | "WEDGE_52"
        | "WEDGE_54"
        | "WEDGE_56"
        | "WEDGE_58"
        | "WEDGE_60"
        | "PUTTER";
      course_feature_kind:
        "GREEN" | "PIN" | "TEE" | "FAIRWAY" | "BUNKER" | "WATER" | "HOLE_LINE";
      drive_direction: "LEFT" | "CENTER" | "RIGHT";
      drive_quality: "GOOD" | "NEUTRAL" | "BAD" | "DISASTER";
      friendship_status: "PENDING" | "ACCEPTED";
      hole_tracking: "FULL" | "QUICK" | "SKIPPED";
      invite_status: "PENDING" | "ACCEPTED" | "DECLINED";
      miss_reason: "DECISION" | "EXECUTION" | "NEITHER";
      nine: "FRONT" | "BACK";
      over_par_cause:
        "PENALTY" | "NO_LOOK" | "THREE_PUTT" | "SHORT_GAME" | "MISSED_GREEN";
      position_source: "MARK" | "TEE" | "HAND";
      putt_bucket:
        "UNDER_3" | "FT_3_5" | "FT_6_10" | "FT_11_20" | "FT_21_30" | "OVER_30";
      report_reason: "OFFENSIVE_USERNAME" | "HARASSMENT" | "SPAM" | "OTHER";
      round_status: "IN_PROGRESS" | "COMPLETED";
      round_visibility: "PRIVATE" | "FRIENDS";
      short_game_type: "CHIP" | "PITCH" | "BUNKER" | "FLOP" | "OTHER";
      shot_purpose: "TEE" | "ATTACK_GREEN" | "RECOVERY" | "SHORT_GAME" | "PUTT";
    };
    CompositeTypes: {
      [_ in never]: never;
    };
  };
};

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">;

type DefaultSchema = DatabaseWithoutInternals[Extract<
  keyof Database,
  "public"
>];

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R;
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R;
      }
      ? R
      : never
    : never;

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    keyof DefaultSchema["Tables"] | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I;
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I;
      }
      ? I
      : never
    : never;

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    keyof DefaultSchema["Tables"] | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U;
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U;
      }
      ? U
      : never
    : never;

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    keyof DefaultSchema["Enums"] | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never;

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never;

export const Constants = {
  graphql_public: {
    Enums: {},
  },
  public: {
    Enums: {
      approach_distance_bucket: [
        "Y_UNDER_100",
        "Y_100_150",
        "Y_150_200",
        "Y_200_PLUS",
      ],
      approach_result: [
        "LONG_LEFT",
        "LONG",
        "LONG_RIGHT",
        "LEFT",
        "GIR",
        "RIGHT",
        "SHORT_LEFT",
        "SHORT",
        "SHORT_RIGHT",
      ],
      club: [
        "DRIVER",
        "WOOD_2",
        "WOOD_3",
        "WOOD_4",
        "WOOD_5",
        "WOOD_7",
        "WOOD_9",
        "HYBRID_2",
        "HYBRID_3",
        "HYBRID_4",
        "HYBRID_5",
        "HYBRID_6",
        "IRON_1",
        "IRON_2",
        "IRON_3",
        "IRON_4",
        "IRON_5",
        "IRON_6",
        "IRON_7",
        "IRON_8",
        "IRON_9",
        "PW",
        "GW",
        "SW",
        "LW",
        "WEDGE_48",
        "WEDGE_50",
        "WEDGE_52",
        "WEDGE_54",
        "WEDGE_56",
        "WEDGE_58",
        "WEDGE_60",
        "PUTTER",
      ],
      course_feature_kind: [
        "GREEN",
        "PIN",
        "TEE",
        "FAIRWAY",
        "BUNKER",
        "WATER",
        "HOLE_LINE",
      ],
      drive_direction: ["LEFT", "CENTER", "RIGHT"],
      drive_quality: ["GOOD", "NEUTRAL", "BAD", "DISASTER"],
      friendship_status: ["PENDING", "ACCEPTED"],
      hole_tracking: ["FULL", "QUICK", "SKIPPED"],
      invite_status: ["PENDING", "ACCEPTED", "DECLINED"],
      miss_reason: ["DECISION", "EXECUTION", "NEITHER"],
      nine: ["FRONT", "BACK"],
      over_par_cause: [
        "PENALTY",
        "NO_LOOK",
        "THREE_PUTT",
        "SHORT_GAME",
        "MISSED_GREEN",
      ],
      position_source: ["MARK", "TEE", "HAND"],
      putt_bucket: [
        "UNDER_3",
        "FT_3_5",
        "FT_6_10",
        "FT_11_20",
        "FT_21_30",
        "OVER_30",
      ],
      report_reason: ["OFFENSIVE_USERNAME", "HARASSMENT", "SPAM", "OTHER"],
      round_status: ["IN_PROGRESS", "COMPLETED"],
      round_visibility: ["PRIVATE", "FRIENDS"],
      short_game_type: ["CHIP", "PITCH", "BUNKER", "FLOP", "OTHER"],
      shot_purpose: ["TEE", "ATTACK_GREEN", "RECOVERY", "SHORT_GAME", "PUTT"],
    },
  },
} as const;
