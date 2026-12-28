import { useState } from "react";
import * as Updates from "expo-updates";

/**
 * expo-updates checks for and downloads updates in the background at launch, and
 * runs them on the next cold start. This hook only offers an earlier restart. It
 * must never reload by itself: someone may be in the middle of scoring a ball.
 */
export const useUpdateCheck = () => {
  const { isUpdateAvailable, isUpdatePending } = Updates.useUpdates();
  const [isDownloading, setIsDownloading] = useState(false);

  const downloadAndRestart = async () => {
    try {
      setIsDownloading(true);
      if (!isUpdatePending) {
        await Updates.fetchUpdateAsync();
      }
      await Updates.reloadAsync();
    } catch (error) {
      console.error("Error installing update:", error);
      setIsDownloading(false);
    }
  };

  return {
    isUpdateAvailable: isUpdateAvailable || isUpdatePending,
    isDownloading,
    downloadAndRestart,
  };
};
