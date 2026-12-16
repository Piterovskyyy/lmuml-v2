import { lazy } from "react";

export const PlayerAccountPage = lazy(() =>
  import("@/features/account/components/PlayerAccountPage").then(({ PlayerAccountPage }) => ({
    default: PlayerAccountPage,
  })),
);
export const StatisticsPage = lazy(() =>
  import("@/features/statistics/StatisticsPage").then(({ StatisticsPage }) => ({
    default: StatisticsPage,
  })),
);
export const MatchesPage = lazy(() =>
  import("@/features/matches/components/MatchesPage").then(({ MatchesPage }) => ({
    default: MatchesPage,
  })),
);
export const PredictionsPage = lazy(() =>
  import("@/features/predictions/components/PredictionsPage").then(({ PredictionsPage }) => ({
    default: PredictionsPage,
  })),
);
export const PublishedPredictionsPage = lazy(() =>
  import("@/features/predictions/components/PublishedPredictionsPage").then(
    ({ PublishedPredictionsPage }) => ({ default: PublishedPredictionsPage }),
  ),
);
export const RankingPage = lazy(() =>
  import("@/features/ranking/RankingPage").then(({ RankingPage }) => ({ default: RankingPage })),
);
export const PlayersPredictionsPage = lazy(() =>
  import("@/features/players-predictions/PlayersPredictionsPage").then(
    ({ PlayersPredictionsPage }) => ({ default: PlayersPredictionsPage }),
  ),
);
