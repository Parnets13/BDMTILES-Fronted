import api from '../config/api.js';

/**
 * Google review collection and the per-review incentive.
 *
 * The incentive is a flat amount configured on the branch, so there is no rule to
 * fetch here — the server snapshots the amount when the review is recorded.
 */
const googleReviewService = {
  /** Customers who have not left a review yet, plus the branch link and rate. */
  getEligible: (params = {}) => api.get('/google-reviews/eligible', { params }),

  /** Reviews already collected, with payout totals for the same filter. */
  getReviews: (params = {}) => api.get('/google-reviews', { params }),

  collect: (customerId, data = {}) => api.post(`/google-reviews/${customerId}/collect`, data),

  reverse: (customerId) => api.post(`/google-reviews/${customerId}/reverse`),

  setIncentivePaid: (customerId, action) =>
    api.patch(`/google-reviews/${customerId}/incentive`, { action }),
};

export default googleReviewService;
