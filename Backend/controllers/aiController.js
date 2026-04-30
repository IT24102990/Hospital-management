const { refreshAiModel } = require('../services/aiModelRefreshService');

exports.refreshModel = async (_req, res) => {
    try {
        const result = await refreshAiModel();
        return res.json({
            message: 'AI model refreshed successfully',
            data: result
        });
    } catch (error) {
        return res.status(500).json({
            error: error.message || 'Failed to refresh AI model'
        });
    }
};
