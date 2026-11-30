import { DEFAULT_SECONDS_PER_QUESTION } from "../data/defaults.js";
import { cb } from "../utils.js";

export const computeMastery = ({ correct, attempts, averageTimeMs, targetTimeMs = DEFAULT_SECONDS_PER_QUESTION * 1000, alpha = 2, beta = 2, accuracy = null }) => {
    if (!attempts || attempts < 1) return { mastery: 0, smoothedAccuracy: 0.5, timingPenalty: 0, volumeMultiplier: 0 };
    const smoothedAccuracy = (correct + alpha) / (attempts + alpha + beta);
    const accuracyScore = (Number.isFinite(accuracy) ? accuracy : smoothedAccuracy) * 100;
    const volumeMultiplier = cb.numb.constrain(cb.real.sqrt(attempts / 20), [0, 1]);
    const timingPenalty = averageTimeMs > targetTimeMs ? cb.numb.constrain((averageTimeMs / targetTimeMs - 1) * 10, [0, 15]) : 0;
    const mastery = cb.numb.constrain(cb.numb.roundTo(accuracyScore * volumeMultiplier - timingPenalty, 0.01), [0, 100]);
    return { mastery, smoothedAccuracy, timingPenalty, volumeMultiplier };
}
