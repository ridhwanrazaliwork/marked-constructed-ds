export function masteryBand(percentage) {
  const value = Number(percentage);
  if (!Number.isFinite(value)) return { key: "unknown", label: "Not marked", color: "#9baca2" };
  if (value < 50) return { key: "weak", label: "Weak", color: "#d26b45" };
  if (value < 85) return { key: "developing", label: "Getting there", color: "#b58a3a" };
  return { key: "strong", label: "Strong", color: "#2c8065" };
}

/**
 * A small deterministic knowledge map. Topic nodes are coloured by mastery;
 * study-section nodes are linked when the brief section and the marked topic
 * share a source chunk. The lines are evidence links, not an AI-generated
 * prerequisite ontology.
 */
export function buildLearningMap({ brief, topicStats } = {}) {
  const sections = (Array.isArray(brief?.sections) ? brief.sections : [])
    .filter((section) => section && section.heading)
    .slice(0, 7)
    .map((section, index) => ({
      id: `sec_${index + 1}`,
      heading: String(section.heading).trim(),
      sourceIds: Array.isArray(section.sourceIds) ? section.sourceIds : []
    }));
  const topics = (Array.isArray(topicStats) ? topicStats : [])
    .filter((item) => item && item.topic && Number.isFinite(Number(item.percentage)))
    .slice(0, 10)
    .map((item, index) => {
      const band = masteryBand(item.percentage);
      return {
        id: `topic_${index + 1}`,
        topic: String(item.topic).trim(),
        percentage: Number(item.percentage),
        sourceIds: Array.isArray(item.sourceIds) ? item.sourceIds : [],
        band: band.key,
        bandLabel: band.label,
        color: band.color
      };
    });
  const edges = [];
  for (const topic of topics) {
    const shared = new Set(topic.sourceIds);
    for (const section of sections) {
      if (section.sourceIds.some((sourceId) => shared.has(sourceId))) {
        edges.push({ from: section.id, to: topic.id, sourceIds: section.sourceIds.filter((id) => shared.has(id)) });
      }
    }
  }
  return {
    status: topics.length ? "ready" : "no-data",
    sections,
    topics,
    edges,
    weakCount: topics.filter((topic) => topic.band === "weak").length
  };
}
