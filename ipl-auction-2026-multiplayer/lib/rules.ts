export const TEAMS = [
  "Chennai Super Kings", "Delhi Capitals", "Gujarat Titans", "Kolkata Knight Riders",
  "Lucknow Super Giants", "Mumbai Indians", "Punjab Kings", "Rajasthan Royals",
  "Royal Challengers Bengaluru", "Sunrisers Hyderabad"
] as const;

export const PURSE_CRORE = 80;
export const MIN_SQUAD = 15;
export const MAX_SQUAD = 21;
export const MAX_OVERSEAS = 8;
export const RETENTIONS = 5;
export const BID_SECONDS = 30;

export type Role = "WK" | "BAT" | "AR" | "BOWL";
export type Player = {
  id: string; name: string; team2026: string; role: Role; overseas: boolean;
  battingStyle?: string; bowlingStyle?: string; photoUrl?: string;
  basePriceCrore: number | null; auctionStatus?: "auctioned" | "retained";
  careerStats?: Record<string, string | number>;
  season2026Stats?: Record<string, string | number>;
};

export function validateSquad(players: Player[]) {
  if (players.length > MAX_SQUAD) throw new Error("Squad limit is 21 players.");
  if (players.filter(p => p.overseas).length > MAX_OVERSEAS) throw new Error("Maximum 8 overseas players allowed.");
}
