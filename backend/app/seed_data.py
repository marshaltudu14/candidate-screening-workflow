"""Invented openings and people for the simulator. No number here can be dialled."""

OPENINGS = [
    {
        "opening": {'title': 'Java developer', 'company_name': 'Acme Softworks', 'language': 'en', 'must_have': [{'term': 'Java', 'aliases': []}, {'term': 'Spring', 'aliases': ['Spring Boot']}], 'good_to_have': [{'term': 'microservices', 'aliases': []}], 'min_years': 3, 'call_context': 'We are hiring a Java developer for our product team.', 'questions': [{'id': 'notice', 'text': 'What is your notice period in days?', 'kind': 'number', 'accept': {'max': 60}}, {'id': 'pay', 'text': 'What pay do you expect per year, in lakhs?', 'kind': 'number', 'accept': None}], 'location': None, 'education': None},
        "resumes": [
            ['Asha Verma', 'Phone: +91 00000 00001', 'Email: asha.1@example.com', '5 years of experience', 'Experience', 'Java professional', 'Spring Boot microservices', 'Education', 'Graduate, 2018'],
            ['Rohan Iyer', 'Phone: +91 00000 00002', 'Email: rohan.2@example.com', '4 years of experience', 'Experience', 'Java professional', 'Spring Boot REST APIs', 'Education', 'Graduate, 2018'],
            ['Meera Nair', 'Phone: +91 00000 00003', 'Email: meera.3@example.com', '6 years of experience', 'Experience', 'Java professional', 'Spring services', 'Education', 'Graduate, 2018'],
            ['Kabir Sen', 'Phone: +91 00000 00005', 'Email: kabir.5@example.com', '4 years of experience', 'Experience', 'Java professional', 'Spring Boot', 'Education', 'Graduate, 2018'],
            ['Divya Rao', 'Phone: +91 00000 00006', 'Email: divya.6@example.com', '7 years of experience', 'Experience', 'Java professional', 'Spring Boot', 'Education', 'Graduate, 2018'],
            ['Farhan Ali', 'Phone: +91 00000 00012', 'Email: farhan.12@example.com', '3 years of experience', 'Experience', 'Java professional', 'Jakarta servlets', 'Education', 'Graduate, 2018'],
            ['Sneha Patil', 'Phone: +91 00000 00018', 'Email: sneha.18@example.com', '2 years of experience', 'Experience', 'Python professional', 'Django dashboards', 'Education', 'Graduate, 2018'],
        ],
    },
    {
        "opening": {'title': 'Voice process executive', 'company_name': 'Central Contact Services', 'language': 'hi', 'must_have': [{'term': 'Customer support', 'aliases': []}], 'good_to_have': [{'term': 'English communication', 'aliases': []}], 'min_years': 0, 'call_context': 'यह इंदौर में वॉयस प्रोसेस की नौकरी है।', 'questions': [{'id': 'shift', 'text': 'क्या आप रोटेशनल शिफ्ट में काम कर सकते हैं?', 'kind': 'yes_no', 'accept': {'equals': True}}], 'location': None, 'education': None},
        "resumes": [
            ['Ankit Sharma', 'Phone: +91 00000 00013', 'Email: ankit.13@example.com', '2 years of experience', 'Experience', 'Customer support professional', 'English communication', 'Education', 'Graduate, 2018'],
            ['Pooja Yadav', 'Phone: +91 00000 00004', 'Email: pooja.4@example.com', '1 years of experience', 'Experience', 'Customer support professional', 'English communication', 'Education', 'Graduate, 2018'],
            ['Imran Khan', 'Phone: +91 00000 00007', 'Email: imran.7@example.com', '3 years of experience', 'Experience', 'Customer support professional', 'English communication', 'Education', 'Graduate, 2018'],
            ['Neha Jain', 'Phone: +91 00000 00008', 'Email: neha.8@example.com', '2 years of experience', 'Experience', 'Customer support professional', 'English communication', 'Education', 'Graduate, 2018'],
            ['Vikas Dubey', 'Phone: +91 00000 00009', 'Email: vikas.9@example.com', '4 years of experience', 'Experience', 'Customer support professional', 'English communication', 'Education', 'Graduate, 2018'],
            ['Ritu Malviya', 'Phone: +91 00000 00014', 'Email: ritu.14@example.com', '1 years of experience', 'Experience', 'Customer support professional', 'Hindi calling', 'Education', 'Graduate, 2018'],
        ],
    },
    {
        "opening": {'title': 'Staff nurse', 'company_name': 'Lakeside Clinics', 'language': 'en', 'must_have': [{'term': 'Registered Nurse', 'aliases': ['nursing registration']}], 'good_to_have': [{'term': 'ICU', 'aliases': []}], 'min_years': 2, 'call_context': 'We are hiring nurses for our three clinics.', 'questions': [{'id': 'nights', 'text': 'Can you work night shifts?', 'kind': 'yes_no', 'accept': {'equals': True}}], 'location': None, 'education': None},
        "resumes": [
            ['Anjali Thomas', 'Phone: +91 00000 00010', 'Email: anjali.10@example.com', '4 years of experience', 'Experience', 'Registered Nurse professional', 'Patient care in ICU', 'Education', 'Graduate, 2018'],
            ['Jisha Mathew', 'Phone: +91 00000 00011', 'Email: jisha.11@example.com', '3 years of experience', 'Experience', 'Registered Nurse professional', 'Patient care on wards', 'Education', 'Graduate, 2018'],
            ['Rekha Menon', 'Phone: +91 00000 00015', 'Email: rekha.15@example.com', '6 years of experience', 'Experience', 'Registered Nurse professional', 'Patient care', 'Education', 'Graduate, 2018'],
            ['Sanu Joseph', 'Phone: +91 00000 00016', 'Email: sanu.16@example.com', '3 years of experience', 'Experience', 'Ward assistant professional', 'Patient care', 'Education', 'Graduate, 2018'],
            ['Deepa Pillai', 'Phone: +91 00000 00017', 'Email: deepa.17@example.com', '2 years of experience', 'Experience', 'Registered Nurse professional', 'Patient care', 'Education', 'Graduate, 2018'],
        ],
    },
]
