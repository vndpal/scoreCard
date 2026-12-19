export const STORAGE_ITEMS = {
  IS_NEW_MATCH: "isNewMatch",
  SETTINGS: "settings",
  USER_CLUB: "userClub",
  THEME: "theme",
  TEAM_SELECTION_CAPTAINS: "teamSelectionCaptains",
  OFFLINE_CACHE: "offlineCache",
  // Survives an app kill, unlike the in-memory sync counters, so a relaunch can
  // still tell that this phone is holding entries the server has never seen.
  PENDING_WRITES: "pendingWrites",
};
