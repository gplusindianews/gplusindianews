// Ad-placement settings the admin controls. The portal reads these to decide
// where (and how often) Sponsored cards appear. In production these persist via
// updateAdPlacements() into adSettings/{tenantId}; here they live in App state.

export type AdPlacements = {
  homeSponsored: boolean; // Sponsored cards in home feed sections
  frequency: number; // insert one after every N cards
  districtPages: boolean; // Sponsored cards on district/tag pages
  videoDetail: boolean; // Sponsored card on the video page
  inFeed: boolean; // full-screen sponsored video in the mobile feed
  banner: boolean; // banner strip between home sections
};

export const DEFAULT_AD_PLACEMENTS: AdPlacements = {
  homeSponsored: false,
  frequency: 5,
  districtPages: false,
  videoDetail: false,
  inFeed: false,
  banner: false,
};

export type SponsoredAd = {
  headline: string;
  advertiser: string;
  cta: string;
  url: string;
  imageUrl: string;
  stateId: string; // empty = all India
  districtId: string;
};
