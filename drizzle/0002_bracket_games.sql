CREATE TABLE "bracket_games" (
	"season" integer NOT NULL,
	"position" integer NOT NULL,
	"round" integer NOT NULL,
	"round_title" text NOT NULL,
	"region" integer,
	"match_id" text NOT NULL,
	"next_position" integer,
	"next_slot" text,
	"top_slug" text,
	"top_seed" integer,
	"bottom_slug" text,
	"bottom_seed" integer,
	"winner_slug" text,
	"game_date" date,
	"start_time" timestamp with time zone,
	"broadcast" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "bracket_games_season_position_pk" PRIMARY KEY("season","position")
);
--> statement-breakpoint
ALTER TABLE "bracket_games" ADD CONSTRAINT "bracket_games_top_slug_teams_slug_fk" FOREIGN KEY ("top_slug") REFERENCES "public"."teams"("slug") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bracket_games" ADD CONSTRAINT "bracket_games_bottom_slug_teams_slug_fk" FOREIGN KEY ("bottom_slug") REFERENCES "public"."teams"("slug") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bracket_games" ADD CONSTRAINT "bracket_games_winner_slug_teams_slug_fk" FOREIGN KEY ("winner_slug") REFERENCES "public"."teams"("slug") ON DELETE no action ON UPDATE no action;