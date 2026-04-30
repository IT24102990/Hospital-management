const budgetController = require('../controllers/budgetController');

const ONE_MINUTE_MS = 60 * 1000;

let intervalRef = null;

const runReminderCheck = async () => {
    await budgetController.processMonthlyReminderSchedule();
};

const startFutureBudgetReminderService = () => {
    if (intervalRef) return;

    // Run once at startup, then every minute. Duplicate sends are prevented by month tracking.
    runReminderCheck().catch((error) => {
        console.error('Initial future budget reminder check failed:', error.message || error);
    });

    intervalRef = setInterval(() => {
        runReminderCheck().catch((error) => {
            console.error('Future budget reminder check failed:', error.message || error);
        });
    }, ONE_MINUTE_MS);
};

module.exports = { startFutureBudgetReminderService };
