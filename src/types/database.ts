
export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[]

export type Database = {
  
  "graphql_public": {
          Tables: {
            [_ in never]: never
          }
          Views: {
            [_ in never]: never
          }
          Functions: {
            "graphql":
{ Args: { "extensions"?: Json,"operationName"?: string,"query"?: string,"variables"?: Json }; Returns: Json
                           }
          }
          Enums: {
            [_ in never]: never
          }
          CompositeTypes: {
            [_ in never]: never
          }
        },"public": {
          Tables: {
            "course_geometry_fetches": {
                  Row: {
                    "course_id": string,"coverage": NonNullable<Json>,"fetched_at": string,"osm_course": string | null,"status": string,"warnings": NonNullable<Json>
                  }
                  ComputedFields: never
                  Insert: {
                    "course_id": string,"coverage"?: NonNullable<Json>,"fetched_at"?: string,"osm_course"?: string | null,"status": string,"warnings"?: NonNullable<Json>
                  }
                  Update: {
                    "course_id"?: string,"coverage"?: NonNullable<Json>,"fetched_at"?: string,"osm_course"?: string | null,"status"?: string,"warnings"?: NonNullable<Json>
                  }
                  Relationships: [
                    {
      foreignKeyName: "course_geometry_fetches_course_id_fkey"
      columns: ["course_id"]
isOneToOne: true
      referencedRelation: "courses"
      referencedColumns: ["id"]
    }
                  ]
                },"course_hole_features": {
                  Row: {
                    "course_id": string,"external_id": string | null,"fetched_at": string,"geometry": NonNullable<Json>,"hole_number": number,"id": string,"kind": Database["public"]['Enums']["course_feature_kind"],"properties": NonNullable<Json>,"source": string
                  }
                  ComputedFields: never
                  Insert: {
                    "course_id": string,"external_id"?: string | null,"fetched_at"?: string,"geometry": NonNullable<Json>,"hole_number": number,"id"?: string,"kind": Database["public"]['Enums']["course_feature_kind"],"properties"?: NonNullable<Json>,"source"?: string
                  }
                  Update: {
                    "course_id"?: string,"external_id"?: string | null,"fetched_at"?: string,"geometry"?: NonNullable<Json>,"hole_number"?: number,"id"?: string,"kind"?: Database["public"]['Enums']["course_feature_kind"],"properties"?: NonNullable<Json>,"source"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "course_hole_features_course_id_fkey"
      columns: ["course_id"]
isOneToOne: false
      referencedRelation: "courses"
      referencedColumns: ["id"]
    }
                  ]
                },"course_search_cache": {
                  Row: {
                    "fetched_at": string,"hit_count": number,"query": string
                  }
                  ComputedFields: never
                  Insert: {
                    "fetched_at"?: string,"hit_count"?: number,"query": string
                  }
                  Update: {
                    "fetched_at"?: string,"hit_count"?: number,"query"?: string
                  }
                  Relationships: [
                    
                  ]
                },"courses": {
                  Row: {
                    "city": string | null,"country": string | null,"created_at": string,"created_by": string | null,"external_id": string | null,"facility_name": string | null,"id": string,"latitude": number | null,"longitude": number | null,"name": string,"source": string,"state": string | null,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "city"?: string | null,"country"?: string | null,"created_at"?: string,"created_by"?: string | null,"external_id"?: string | null,"facility_name"?: string | null,"id"?: string,"latitude"?: number | null,"longitude"?: number | null,"name": string,"source"?: string,"state"?: string | null,"updated_at"?: string
                  }
                  Update: {
                    "city"?: string | null,"country"?: string | null,"created_at"?: string,"created_by"?: string | null,"external_id"?: string | null,"facility_name"?: string | null,"id"?: string,"latitude"?: number | null,"longitude"?: number | null,"name"?: string,"source"?: string,"state"?: string | null,"updated_at"?: string
                  }
                  Relationships: [
                    
                  ]
                },"green_marks": {
                  Row: {
                    "accuracy_m": number,"course_id": string,"created_at": string,"hole_number": number,"id": string,"lat": number,"lng": number,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "accuracy_m": number,"course_id": string,"created_at"?: string,"hole_number": number,"id"?: string,"lat": number,"lng": number,"user_id": string
                  }
                  Update: {
                    "accuracy_m"?: number,"course_id"?: string,"created_at"?: string,"hole_number"?: number,"id"?: string,"lat"?: number,"lng"?: number,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "green_marks_course_id_fkey"
      columns: ["course_id"]
isOneToOne: false
      referencedRelation: "courses"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "green_marks_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "users"
      referencedColumns: ["id"]
    }
                  ]
                },"round_holes": {
                  Row: {
                    "created_at": string,"green_lat": number | null,"green_lng": number | null,"handicap": number | null,"hole_number": number,"id": string,"par": number,"putts": number | null,"round_id": string,"score": number | null,"tee_set_hole_id": string | null,"tracking_mode": Database["public"]['Enums']["hole_tracking"],"updated_at": string,"yardage": number | null
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"green_lat"?: number | null,"green_lng"?: number | null,"handicap"?: number | null,"hole_number": number,"id"?: string,"par": number,"putts"?: number | null,"round_id": string,"score"?: number | null,"tee_set_hole_id"?: string | null,"tracking_mode"?: Database["public"]['Enums']["hole_tracking"],"updated_at"?: string,"yardage"?: number | null
                  }
                  Update: {
                    "created_at"?: string,"green_lat"?: number | null,"green_lng"?: number | null,"handicap"?: number | null,"hole_number"?: number,"id"?: string,"par"?: number,"putts"?: number | null,"round_id"?: string,"score"?: number | null,"tee_set_hole_id"?: string | null,"tracking_mode"?: Database["public"]['Enums']["hole_tracking"],"updated_at"?: string,"yardage"?: number | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "round_holes_round_id_fkey"
      columns: ["round_id"]
isOneToOne: false
      referencedRelation: "rounds"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "round_holes_round_id_fkey"
      columns: ["round_id"]
isOneToOne: false
      referencedRelation: "v_round_summary"
      referencedColumns: ["round_id"]
    },{
      foreignKeyName: "round_holes_tee_set_hole_id_fkey"
      columns: ["tee_set_hole_id"]
isOneToOne: false
      referencedRelation: "tee_set_holes"
      referencedColumns: ["id"]
    }
                  ]
                },"rounds": {
                  Row: {
                    "course_id": string | null,"course_name": string,"created_at": string,"hole_count": number,"id": string,"notes": string | null,"played_at": string,"starting_nine": Database["public"]['Enums']["nine"] | null,"status": Database["public"]['Enums']["round_status"],"tee_set_id": string | null,"tee_set_name": string,"updated_at": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "course_id"?: string | null,"course_name": string,"created_at"?: string,"hole_count"?: number,"id"?: string,"notes"?: string | null,"played_at"?: string,"starting_nine"?: Database["public"]['Enums']["nine"] | null,"status"?: Database["public"]['Enums']["round_status"],"tee_set_id"?: string | null,"tee_set_name": string,"updated_at"?: string,"user_id": string
                  }
                  Update: {
                    "course_id"?: string | null,"course_name"?: string,"created_at"?: string,"hole_count"?: number,"id"?: string,"notes"?: string | null,"played_at"?: string,"starting_nine"?: Database["public"]['Enums']["nine"] | null,"status"?: Database["public"]['Enums']["round_status"],"tee_set_id"?: string | null,"tee_set_name"?: string,"updated_at"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "rounds_course_id_fkey"
      columns: ["course_id"]
isOneToOne: false
      referencedRelation: "courses"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "rounds_tee_set_id_fkey"
      columns: ["tee_set_id"]
isOneToOne: false
      referencedRelation: "tee_sets"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "rounds_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "users"
      referencedColumns: ["id"]
    }
                  ]
                },"shots": {
                  Row: {
                    "approach_result": Database["public"]['Enums']["approach_result"] | null,"club": Database["public"]['Enums']["club"] | null,"created_at": string,"decision_error": boolean | null,"drive_direction": Database["public"]['Enums']["drive_direction"] | null,"drive_quality": Database["public"]['Enums']["drive_quality"] | null,"execution_error": boolean | null,"fairway": boolean | null,"gir_opportunity": boolean | null,"id": string,"made": boolean | null,"penalty_strokes": number,"playable": boolean | null,"proximity_feet": number | null,"purpose": Database["public"]['Enums']["shot_purpose"],"putt_bucket": Database["public"]['Enums']["putt_bucket"] | null,"putt_distance_feet": number | null,"round_hole_id": string,"short_game_type": Database["public"]['Enums']["short_game_type"] | null,"shot_number": number,"start_accuracy_m": number | null,"start_lat": number | null,"start_lng": number | null,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "approach_result"?: Database["public"]['Enums']["approach_result"] | null,"club"?: Database["public"]['Enums']["club"] | null,"created_at"?: string,"decision_error"?: boolean | null,"drive_direction"?: Database["public"]['Enums']["drive_direction"] | null,"drive_quality"?: Database["public"]['Enums']["drive_quality"] | null,"execution_error"?: boolean | null,"fairway"?: boolean | null,"gir_opportunity"?: boolean | null,"id": string,"made"?: boolean | null,"penalty_strokes"?: number,"playable"?: boolean | null,"proximity_feet"?: number | null,"purpose": Database["public"]['Enums']["shot_purpose"],"putt_bucket"?: Database["public"]['Enums']["putt_bucket"] | null,"putt_distance_feet"?: number | null,"round_hole_id": string,"short_game_type"?: Database["public"]['Enums']["short_game_type"] | null,"shot_number": number,"start_accuracy_m"?: number | null,"start_lat"?: number | null,"start_lng"?: number | null,"updated_at"?: string
                  }
                  Update: {
                    "approach_result"?: Database["public"]['Enums']["approach_result"] | null,"club"?: Database["public"]['Enums']["club"] | null,"created_at"?: string,"decision_error"?: boolean | null,"drive_direction"?: Database["public"]['Enums']["drive_direction"] | null,"drive_quality"?: Database["public"]['Enums']["drive_quality"] | null,"execution_error"?: boolean | null,"fairway"?: boolean | null,"gir_opportunity"?: boolean | null,"id"?: string,"made"?: boolean | null,"penalty_strokes"?: number,"playable"?: boolean | null,"proximity_feet"?: number | null,"purpose"?: Database["public"]['Enums']["shot_purpose"],"putt_bucket"?: Database["public"]['Enums']["putt_bucket"] | null,"putt_distance_feet"?: number | null,"round_hole_id"?: string,"short_game_type"?: Database["public"]['Enums']["short_game_type"] | null,"shot_number"?: number,"start_accuracy_m"?: number | null,"start_lat"?: number | null,"start_lng"?: number | null,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "shots_round_hole_id_fkey"
      columns: ["round_hole_id"]
isOneToOne: false
      referencedRelation: "round_holes"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "shots_round_hole_id_fkey"
      columns: ["round_hole_id"]
isOneToOne: false
      referencedRelation: "v_hole_outcomes"
      referencedColumns: ["round_hole_id"]
    }
                  ]
                },"tee_set_holes": {
                  Row: {
                    "handicap": number | null,"hole_number": number,"id": string,"par": number,"tee_set_id": string,"yardage": number | null
                  }
                  ComputedFields: never
                  Insert: {
                    "handicap"?: number | null,"hole_number": number,"id"?: string,"par": number,"tee_set_id": string,"yardage"?: number | null
                  }
                  Update: {
                    "handicap"?: number | null,"hole_number"?: number,"id"?: string,"par"?: number,"tee_set_id"?: string,"yardage"?: number | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "tee_set_holes_tee_set_id_fkey"
      columns: ["tee_set_id"]
isOneToOne: false
      referencedRelation: "tee_sets"
      referencedColumns: ["id"]
    }
                  ]
                },"tee_sets": {
                  Row: {
                    "color": string | null,"course_id": string,"course_rating": number | null,"created_at": string,"external_id": string | null,"gender": string,"hole_count": number,"id": string,"name": string,"par": number | null,"slope_rating": number | null,"yardage": number | null
                  }
                  ComputedFields: never
                  Insert: {
                    "color"?: string | null,"course_id": string,"course_rating"?: number | null,"created_at"?: string,"external_id"?: string | null,"gender"?: string,"hole_count"?: number,"id"?: string,"name": string,"par"?: number | null,"slope_rating"?: number | null,"yardage"?: number | null
                  }
                  Update: {
                    "color"?: string | null,"course_id"?: string,"course_rating"?: number | null,"created_at"?: string,"external_id"?: string | null,"gender"?: string,"hole_count"?: number,"id"?: string,"name"?: string,"par"?: number | null,"slope_rating"?: number | null,"yardage"?: number | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "tee_sets_course_id_fkey"
      columns: ["course_id"]
isOneToOne: false
      referencedRelation: "courses"
      referencedColumns: ["id"]
    }
                  ]
                },"user_clubs": {
                  Row: {
                    "club": Database["public"]['Enums']["club"],"created_at": string,"id": string,"label": string | null,"sort_order": number,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "club": Database["public"]['Enums']["club"],"created_at"?: string,"id"?: string,"label"?: string | null,"sort_order"?: number,"user_id": string
                  }
                  Update: {
                    "club"?: Database["public"]['Enums']["club"],"created_at"?: string,"id"?: string,"label"?: string | null,"sort_order"?: number,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "user_clubs_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "users"
      referencedColumns: ["id"]
    }
                  ]
                },"users": {
                  Row: {
                    "created_at": string,"email": string,"id": string,"name": string | null,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"email": string,"id": string,"name"?: string | null,"updated_at"?: string
                  }
                  Update: {
                    "created_at"?: string,"email"?: string,"id"?: string,"name"?: string | null,"updated_at"?: string
                  }
                  Relationships: [
                    
                  ]
                }
          }
          Views: {
            "v_hole_outcomes": {
                  Row: {
                    "course_id": string | null,"gir_opportunity": boolean | null,"green_strokes": number | null,"has_penalty": boolean | null,"hole_count": number,"hole_number": number,"is_birdie": boolean | null,"is_bogey": boolean | null,"is_double_plus": boolean | null,"is_eagle_or_better": boolean | null,"is_gir": boolean | null,"is_par": boolean | null,"one_putt": boolean | null,"par": number,"penalties": number | null,"played_at": string,"putts": number | null,"regulation_cell": Database["public"]['Enums']["approach_result"] | null,"regulation_club": Database["public"]['Enums']["club"] | null,"regulation_proximity_feet": number | null,"regulation_shot_id": string | null,"round_hole_id": string,"round_id": string,"score": number | null,"shot_count": number | null,"status": Database["public"]['Enums']["round_status"],"tee_direction": Database["public"]['Enums']["drive_direction"] | null,"tee_quality": Database["public"]['Enums']["drive_quality"] | null,"tee_set_id": string | null,"three_putt": boolean | null,"to_par": number | null,"tracking_mode": Database["public"]['Enums']["hole_tracking"],"ud_opportunity": boolean | null,"ud_success": boolean | null,"user_id": string
                  }
                  ComputedFields: never
                  Relationships: [
                    {
      foreignKeyName: "round_holes_round_id_fkey"
      columns: ["round_id"]
isOneToOne: false
      referencedRelation: "rounds"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "round_holes_round_id_fkey"
      columns: ["round_id"]
isOneToOne: false
      referencedRelation: "v_round_summary"
      referencedColumns: ["round_id"]
    },{
      foreignKeyName: "rounds_course_id_fkey"
      columns: ["course_id"]
isOneToOne: false
      referencedRelation: "courses"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "rounds_tee_set_id_fkey"
      columns: ["tee_set_id"]
isOneToOne: false
      referencedRelation: "tee_sets"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "rounds_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "users"
      referencedColumns: ["id"]
    }
                  ]
                },"v_round_summary": {
                  Row: {
                    "approaches": number | null,"course_id": string | null,"course_name": string,"fairway_attempts": number | null,"fairways_hit": number | null,"greens_in_regulation": number | null,"hole_count": number,"holes_scored": number | null,"played_at": string,"putt_holes": number | null,"putts_to_18": number | null,"regulation_holes": number | null,"round_id": string,"score_to_18": number | null,"starting_nine": Database["public"]['Enums']["nine"] | null,"status": Database["public"]['Enums']["round_status"],"tee_set_id": string | null,"tee_set_name": string,"tee_shots": number | null,"to_par": number | null,"to_par_to_18": number | null,"total_par": number | null,"total_putts": number | null,"total_score": number | null,"user_id": string
                  }
                  ComputedFields: never
                  Relationships: [
                    {
      foreignKeyName: "rounds_course_id_fkey"
      columns: ["course_id"]
isOneToOne: false
      referencedRelation: "courses"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "rounds_tee_set_id_fkey"
      columns: ["tee_set_id"]
isOneToOne: false
      referencedRelation: "tee_sets"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "rounds_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "users"
      referencedColumns: ["id"]
    }
                  ]
                },"v_shot_positions": {
                  Row: {
                    "club": Database["public"]['Enums']["club"] | null,"course_id": string | null,"distance_to_green_yards": number | null,"green_lat": number | null,"green_lng": number | null,"hole_number": number,"next_lat": number | null,"next_lng": number | null,"next_shot_id": string | null,"par": number,"penalty_strokes": number,"played_at": string,"proximity_feet": number | null,"purpose": Database["public"]['Enums']["shot_purpose"],"round_hole_id": string,"round_id": string,"shot_distance_yards": number | null,"shot_id": string,"shot_number": number,"start_accuracy_m": number | null,"start_lat": number | null,"start_lng": number | null,"status": Database["public"]['Enums']["round_status"],"tee_set_id": string | null,"tracking_mode": Database["public"]['Enums']["hole_tracking"],"user_id": string
                  }
                  ComputedFields: never
                  Relationships: [
                    {
      foreignKeyName: "round_holes_round_id_fkey"
      columns: ["round_id"]
isOneToOne: false
      referencedRelation: "rounds"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "round_holes_round_id_fkey"
      columns: ["round_id"]
isOneToOne: false
      referencedRelation: "v_round_summary"
      referencedColumns: ["round_id"]
    },{
      foreignKeyName: "rounds_course_id_fkey"
      columns: ["course_id"]
isOneToOne: false
      referencedRelation: "courses"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "rounds_tee_set_id_fkey"
      columns: ["tee_set_id"]
isOneToOne: false
      referencedRelation: "tee_sets"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "rounds_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "users"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "shots_round_hole_id_fkey"
      columns: ["round_hole_id"]
isOneToOne: false
      referencedRelation: "round_holes"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "shots_round_hole_id_fkey"
      columns: ["round_hole_id"]
isOneToOne: false
      referencedRelation: "v_hole_outcomes"
      referencedColumns: ["round_hole_id"]
    }
                  ]
                },"v_shots_enriched": {
                  Row: {
                    "approach_result": Database["public"]['Enums']["approach_result"] | null,"club": Database["public"]['Enums']["club"] | null,"course_id": string | null,"course_name": string,"decision_error": boolean | null,"drive_direction": Database["public"]['Enums']["drive_direction"] | null,"drive_quality": Database["public"]['Enums']["drive_quality"] | null,"execution_error": boolean | null,"fairway": boolean | null,"gir_opportunity": boolean | null,"hole_count": number,"hole_number": number,"is_gir": boolean | null,"is_regulation_approach": boolean | null,"made": boolean | null,"miss_left": boolean | null,"miss_long": boolean | null,"miss_right": boolean | null,"miss_short": boolean | null,"par": number,"penalty_strokes": number,"playable": boolean | null,"played_at": string,"proximity_feet": number | null,"purpose": Database["public"]['Enums']["shot_purpose"],"putt_bucket": Database["public"]['Enums']["putt_bucket"] | null,"putt_distance_feet": number | null,"round_hole_id": string,"round_id": string,"short_game_type": Database["public"]['Enums']["short_game_type"] | null,"shot_id": string,"shot_number": number,"status": Database["public"]['Enums']["round_status"],"strokes_used": number | null,"tee_set_id": string | null,"tee_set_name": string,"tracking_mode": Database["public"]['Enums']["hole_tracking"],"user_id": string
                  }
                  ComputedFields: never
                  Relationships: [
                    {
      foreignKeyName: "round_holes_round_id_fkey"
      columns: ["round_id"]
isOneToOne: false
      referencedRelation: "rounds"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "round_holes_round_id_fkey"
      columns: ["round_id"]
isOneToOne: false
      referencedRelation: "v_round_summary"
      referencedColumns: ["round_id"]
    },{
      foreignKeyName: "rounds_course_id_fkey"
      columns: ["course_id"]
isOneToOne: false
      referencedRelation: "courses"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "rounds_tee_set_id_fkey"
      columns: ["tee_set_id"]
isOneToOne: false
      referencedRelation: "tee_sets"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "rounds_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "users"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "shots_round_hole_id_fkey"
      columns: ["round_hole_id"]
isOneToOne: false
      referencedRelation: "round_holes"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "shots_round_hole_id_fkey"
      columns: ["round_hole_id"]
isOneToOne: false
      referencedRelation: "v_hole_outcomes"
      referencedColumns: ["round_hole_id"]
    }
                  ]
                }
          }
          Functions: {
            "approach_by_club":
{ Args: { "p_course_id"?: string,"p_from"?: string,"p_last_n"?: number,"p_tee_set_id"?: string,"p_to"?: string }; Returns: Json
                           },
"approach_by_distance":
{ Args: { "p_course_id"?: string,"p_from"?: string,"p_last_n"?: number,"p_tee_set_id"?: string,"p_to"?: string }; Returns: Json
                           },
"approach_distance_bucket_of":
{ Args: { "p_yards": number }; Returns: Database["public"]['Enums']["approach_distance_bucket"]
                           },
"approach_matrix":
{ Args: { "p_course_id"?: string,"p_from"?: string,"p_last_n"?: number,"p_tee_set_id"?: string,"p_to"?: string }; Returns: Json
                           },
"club_distances":
{ Args: { "p_course_id"?: string,"p_from"?: string,"p_last_n"?: number,"p_tee_set_id"?: string,"p_to"?: string }; Returns: Json
                           },
"complete_round":
{ Args: { "p_round_id": string }; Returns: undefined
                           },
"create_manual_course":
{ Args: { "p_city": string,"p_holes": Json,"p_name": string,"p_state": string,"p_tee_set_name": string }; Returns: string
                           },
"default_club_bag":
{ Args: Record<PropertyKey, never>; Returns: {
              "club": Database["public"]['Enums']["club"],"sort_order": number
            }[]
                           },
"distance_m":
{ Args: { "p_lat1": number,"p_lat2": number,"p_lng1": number,"p_lng2": number }; Returns: number
                           },
"distance_yards":
{ Args: { "p_lat1": number,"p_lat2": number,"p_lng1": number,"p_lng2": number }; Returns: number
                           },
"green_centres":
{ Args: { "p_course_id": string }; Returns: {
              "golfers": number,"hole_number": number,"lat": number,"lng": number,"marks": number,"source": string
            }[]
                           },
"matrix_cell_shots":
{ Args: { "p_cell": Database["public"]['Enums']["approach_result"],"p_course_id"?: string,"p_from"?: string,"p_last_n"?: number,"p_limit"?: number,"p_tee_set_id"?: string,"p_to"?: string }; Returns: Json
                           },
"owns_round":
{ Args: { "p_round_id": string }; Returns: boolean
                           },
"owns_round_hole":
{ Args: { "p_round_hole_id": string }; Returns: boolean
                           },
"reset_club_bag":
{ Args: Record<PropertyKey, never>; Returns: {
              "club": Database["public"]['Enums']["club"],
"created_at": string,
"id": string,
"label": string | null,
"sort_order": number,
"user_id": string
            }[]
                          SetofOptions: {
        from: "*"
        to: "user_clubs"
        isOneToOne: false
        isSetofReturn: true
      } },
"round_stats":
{ Args: { "p_round_id": string }; Returns: Json
                           },
"score_trend":
{ Args: { "p_course_id"?: string,"p_from"?: string,"p_last_n"?: number,"p_tee_set_id"?: string,"p_to"?: string }; Returns: Json
                           },
"select_rounds":
{ Args: { "p_course_id"?: string,"p_from"?: string,"p_last_n"?: number,"p_tee_set_id"?: string,"p_to"?: string }; Returns: string[]
                           },
"set_round_hole_count":
{ Args: { "p_hole_count": number,"p_round_id": string,"p_starting_nine"?: Database["public"]['Enums']["nine"] }; Returns: undefined
                           },
"skip_unplayed_holes":
{ Args: { "p_round_id": string }; Returns: number
                           },
"start_round":
{ Args: { "p_course_id": string,"p_hole_count"?: number,"p_played_at"?: string,"p_starting_nine"?: Database["public"]['Enums']["nine"],"p_tee_set_id": string }; Returns: string
                           },
"stat_metric":
{ Args: { "p_attempts"?: number,"p_denominator": number,"p_numerator": number,"p_observations"?: number }; Returns: Json
                           },
"stat_per_18":
{ Args: { "p_count": number,"p_holes": number }; Returns: Json
                           },
"stats_approach":
{ Args: { "p_course_id"?: string,"p_from"?: string,"p_last_n"?: number,"p_tee_set_id"?: string,"p_to"?: string }; Returns: Json
                           },
"stats_drive_distance":
{ Args: { "p_course_id"?: string,"p_from"?: string,"p_last_n"?: number,"p_tee_set_id"?: string,"p_to"?: string }; Returns: Json
                           },
"stats_driving":
{ Args: { "p_course_id"?: string,"p_from"?: string,"p_last_n"?: number,"p_tee_set_id"?: string,"p_to"?: string }; Returns: Json
                           },
"stats_overview":
{ Args: { "p_course_id"?: string,"p_from"?: string,"p_last_n"?: number,"p_tee_set_id"?: string,"p_to"?: string }; Returns: Json
                           },
"stats_scoring":
{ Args: { "p_course_id"?: string,"p_from"?: string,"p_last_n"?: number,"p_tee_set_id"?: string,"p_to"?: string }; Returns: Json
                           },
"sync_round_hole":
{ Args: { "p_hole": Json,"p_round_id": string }; Returns: Json
                           }
          }
          Enums: {
            "approach_distance_bucket": "Y_UNDER_100"|"Y_100_150"|"Y_150_200"|"Y_200_PLUS","approach_result": "LONG_LEFT"|"LONG"|"LONG_RIGHT"|"LEFT"|"GIR"|"RIGHT"|"SHORT_LEFT"|"SHORT"|"SHORT_RIGHT","club": "DRIVER"|"WOOD_2"|"WOOD_3"|"WOOD_4"|"WOOD_5"|"WOOD_7"|"WOOD_9"|"HYBRID_2"|"HYBRID_3"|"HYBRID_4"|"HYBRID_5"|"HYBRID_6"|"IRON_1"|"IRON_2"|"IRON_3"|"IRON_4"|"IRON_5"|"IRON_6"|"IRON_7"|"IRON_8"|"IRON_9"|"PW"|"GW"|"SW"|"LW"|"WEDGE_48"|"WEDGE_50"|"WEDGE_52"|"WEDGE_54"|"WEDGE_56"|"WEDGE_58"|"WEDGE_60"|"PUTTER","course_feature_kind": "GREEN"|"PIN"|"TEE"|"FAIRWAY"|"BUNKER"|"WATER"|"HOLE_LINE","drive_direction": "LEFT"|"CENTER"|"RIGHT","drive_quality": "GOOD"|"NEUTRAL"|"BAD"|"DISASTER","hole_tracking": "FULL"|"QUICK"|"SKIPPED","nine": "FRONT"|"BACK","putt_bucket": "UNDER_3"|"FT_3_5"|"FT_6_10"|"FT_11_20"|"FT_21_30"|"OVER_30","round_status": "IN_PROGRESS"|"COMPLETED","short_game_type": "CHIP"|"PITCH"|"BUNKER"|"FLOP"|"OTHER","shot_purpose": "TEE"|"ATTACK_GREEN"|"RECOVERY"|"SHORT_GAME"|"PUTT"
          }
          CompositeTypes: {
            [_ in never]: never
          }
        }
}

type DatabaseWithoutInternals = Omit<Database, '__InternalSupabase'>

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
  ? (DefaultSchema["Tables"] & DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
      Row: infer R
    }
    ? R
    : never
  : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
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
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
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
  EnumName extends DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never = never
> = DefaultSchemaEnumNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
  ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
  : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never = never
> = PublicCompositeTypeNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
  ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
  : never

export const Constants = {
  "graphql_public": {
          Enums: {
            
          }
        },"public": {
          Enums: {
            "approach_distance_bucket": ["Y_UNDER_100", "Y_100_150", "Y_150_200", "Y_200_PLUS"],"approach_result": ["LONG_LEFT", "LONG", "LONG_RIGHT", "LEFT", "GIR", "RIGHT", "SHORT_LEFT", "SHORT", "SHORT_RIGHT"],"club": ["DRIVER", "WOOD_2", "WOOD_3", "WOOD_4", "WOOD_5", "WOOD_7", "WOOD_9", "HYBRID_2", "HYBRID_3", "HYBRID_4", "HYBRID_5", "HYBRID_6", "IRON_1", "IRON_2", "IRON_3", "IRON_4", "IRON_5", "IRON_6", "IRON_7", "IRON_8", "IRON_9", "PW", "GW", "SW", "LW", "WEDGE_48", "WEDGE_50", "WEDGE_52", "WEDGE_54", "WEDGE_56", "WEDGE_58", "WEDGE_60", "PUTTER"],"course_feature_kind": ["GREEN", "PIN", "TEE", "FAIRWAY", "BUNKER", "WATER", "HOLE_LINE"],"drive_direction": ["LEFT", "CENTER", "RIGHT"],"drive_quality": ["GOOD", "NEUTRAL", "BAD", "DISASTER"],"hole_tracking": ["FULL", "QUICK", "SKIPPED"],"nine": ["FRONT", "BACK"],"putt_bucket": ["UNDER_3", "FT_3_5", "FT_6_10", "FT_11_20", "FT_21_30", "OVER_30"],"round_status": ["IN_PROGRESS", "COMPLETED"],"short_game_type": ["CHIP", "PITCH", "BUNKER", "FLOP", "OTHER"],"shot_purpose": ["TEE", "ATTACK_GREEN", "RECOVERY", "SHORT_GAME", "PUTT"]
          }
        }
} as const
