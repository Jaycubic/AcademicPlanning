-- Create academic_calendar table
CREATE TABLE IF NOT EXISTS academic_calendar (
    id SERIAL PRIMARY KEY,
    event_name VARCHAR(255) NOT NULL,
    start_date DATE NOT NULL,
    end_date DATE,
    start_day VARCHAR(20),
    end_day VARCHAR(20),
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- Create holiday_list table
CREATE TABLE IF NOT EXISTS holiday_list (
    id SERIAL PRIMARY KEY,
    holiday VARCHAR(255) NOT NULL,
    date DATE NOT NULL,
    day VARCHAR(50) NOT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- Insert data into academic_calendar
INSERT INTO academic_calendar (event_name, start_date, end_date, start_day, end_day) VALUES
('PGB2 & PGC2 Arrival', '2026-07-27', '2026-07-27', 'Monday', 'Monday'),
('PGB1, PGC1, PGPEI and MSc1 Arrival and Registration', '2026-08-01', '2026-08-02', 'Saturday', 'Sunday'),
('PGB1, PGC1, PGPEI and MSc1 Induction and Orientation', '2026-08-03', '2026-08-16', 'Monday', 'Sunday'),
('UGLE1 & BDES1 Arrival and Registration', '2026-08-07', '2026-08-09', 'Friday', 'Sunday'),
('UGLE1 & BDES1 Induction and Orientation', '2026-08-10', '2026-08-16', 'Monday', 'Sunday'),
('PhD2026 Arrival and Registration', '2026-08-10', '2026-08-10', 'Monday', 'Monday'),
('UGLE2, UGLE3, BDES2, BDES3 and MSc2 Arrival', '2026-08-12', '2026-08-13', 'Wednesday', 'Thursday'),
('UGLE4 and BDES4 Arrival', '2026-08-14', '2026-08-14', 'Friday', 'Friday'),
('Oath Taking of Incoming Batches', '2026-08-14', '2026-08-14', 'Friday', 'Friday'),
('Semester 1', '2026-08-17', '2026-12-12', 'Monday', 'Saturday'),
('Term 1', '2026-08-17', '2026-10-10', 'Monday', 'Saturday'),
('Term 2', '2026-10-19', '2026-12-12', 'Monday', 'Saturday'),
('Diwali Break', '2026-11-07', '2026-11-14', 'Saturday', 'Saturday'),
('Winter Break', '2026-12-21', '2027-01-02', 'Monday', 'Saturday'),
('Semester 2', '2027-01-04', '2027-04-24', 'Monday', 'Saturday'),
('Term 3', '2027-01-04', '2027-02-20', 'Monday', 'Saturday'),
('DIP Field Trip', '2027-02-20', '2027-02-27', 'Saturday', 'Saturday'),
('Term 4', '2027-03-01', '2027-04-24', 'Monday', 'Saturday'),
('Convocation 2027', '2027-05-15', '2027-05-15', 'Saturday', 'Saturday'),
('Exams Dates- Term 1', '2026-10-12', '2026-10-17', 'Monday', 'Saturday'),
('Exams Dates- Term 2', '2026-12-14', '2026-12-19', 'Monday', 'Saturday'),
('Exams Dates- Semester 1', '2026-12-14', '2026-12-19', 'Monday', 'Saturday'),
('Exams Dates- Term 3', '2027-02-22', '2027-02-27', 'Monday', 'Saturday'),
('Exams Dates- Term 4', '2027-04-26', '2027-05-03', 'Monday', 'Monday'),
('Exams Dates- Semester 2', '2027-04-26', '2027-05-03', 'Monday', 'Monday'),
('Academy Dates- Term 1', '2026-09-17', '2026-09-19', 'Thursday', 'Saturday'),
('Academy Dates- Term 2', '2026-11-26', '2026-11-28', 'Thursday', 'Saturday'),
('Academy Dates- Term 3', '2027-01-28', '2027-01-30', 'Thursday', 'Saturday'),
('Academy Dates- Term 4', '2027-02-25', '2027-02-27', 'Thursday', 'Saturday');

-- Insert data into holiday_list
INSERT INTO holiday_list (holiday, date, day) VALUES
('Republic Day', '2026-01-26', 'Monday'),
('Holi', '2026-03-04', 'Wednesday'),
('Gudi Padwa', '2026-03-19', 'Thursday'),
('Ramazan Id', '2026-03-21', 'Saturday'),
('Mahavir Jayanti', '2026-03-31', 'Tuesday'),
('Good Friday', '2026-04-03', 'Friday'),
('Dr Ambedkar’s Jayanti', '2026-04-14', 'Tuesday'),
('Maharashtra Day', '2026-05-01', 'Friday'),
('Independence Day', '2026-08-15', 'Saturday'),
('Ganesh Chaturthi', '2026-09-14', 'Monday'),
('Gandhi Jayanti', '2026-10-02', 'Friday'),
('Dussehera', '2026-10-20', 'Tuesday'),
('Diwali (Laxmi Pujan)', '2026-11-08', 'Sunday'),
('Diwali (Padwa)', '2026-11-09', 'Monday'),
('Christmas', '2026-12-25', 'Friday');
