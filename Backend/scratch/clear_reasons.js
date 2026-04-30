require('dotenv').config();
const { createClient } = require('@supabase/supabase-js');

const supabaseUrl = process.env.SUPABASE_URL;
const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
const supabase = createClient(supabaseUrl, supabaseKey);

async function clearAiGeneratedReasons() {
    console.log('Clearing "AI-generated" reasons from existing budget items...');
    
    const { data, error } = await supabase
        .from('future_budget')
        .update({ modified_reason: null })
        .eq('modified_reason', 'AI-generated');

    if (error) {
        console.error('Error updating records:', error);
    } else {
        console.log('Successfully cleared existing AI-generated reasons.');
    }
}

clearAiGeneratedReasons();
