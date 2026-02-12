const FoundationCoursesCache = require('./server/models/FoundationCoursesCache');
const { Op } = require('sequelize');

async function debugCache(batch) {
    try {
        console.log(`Debugging FoundationCoursesCache for batch: ${batch}`);
        
        // Normalize batch like the controller does
        let normalized = batch;
        if (batch.startsWith('B')) {
            normalized = 'UG' + batch.substring(1);
        }

        const allEntries = await FoundationCoursesCache.findAll({
            raw: true
        });

        console.log(`Total entries in cache: ${allEntries.length}`);

        const matches = allEntries.filter(entry => {
            const batchList = entry.batch.split(',').map(b => b.trim());
            return batchList.includes(normalized) || batchList.includes(batch);
        });

        if (matches.length === 0) {
            console.log('No matches found for batch in cache.');
            console.log('Sample batch labels in cache:', [...new Set(allEntries.map(e => e.batch))].slice(0, 10));
        } else {
            console.log(`Found ${matches.length} matches:`);
            matches.forEach(m => {
                console.log(`- Year: ${m.academic_year}, Level: ${m.year_level}, Courses: ${m.mandatory_courses.length}`);
            });
        }

    } catch (error) {
        console.error('Error:', error);
    } finally {
        process.exit();
    }
}

const batch = process.argv[2] || 'UGLE2024';
debugCache(batch);
