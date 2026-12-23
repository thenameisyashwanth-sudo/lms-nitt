import type { Programme } from "@/lib/permissions";

export const DEPARTMENTS = [
  { id: "CSE", name: "Computer Science and Engineering", digit: "06" },
  { id: "ECE", name: "Electronics and Communication Engineering", digit: "08" },
  { id: "EEE", name: "Electrical and Electronics Engineering", digit: "07" },
  { id: "MECH", name: "Mechanical Engineering", digit: "11" },
  { id: "CIVIL", name: "Civil Engineering", digit: "03" },
  { id: "CHEM", name: "Chemical Engineering", digit: "02" },
  { id: "ICE", name: "Instrumentation and Control Engineering", digit: "10" },
  { id: "PROD", name: "Production Engineering", digit: "14" },
  { id: "MME", name: "Metallurgical and Materials Engineering", digit: "12" },
  { id: "ARCH", name: "Architecture", digit: "01" },
] as const;
export type DeptId = (typeof DEPARTMENTS)[number]["id"];

/** code | name | credits | weekly hours | faculty number in the department (1 = HOD) */
type CourseRow = [code: string, name: string, credits: number, hours: number, faculty: number];

export const CURRICULUM: Record<string, CourseRow[]> = {
  "CSE-BTECH-1": [["MAIR11", "Matrices and Calculus", 4, 4, 6], ["PHIR11", "Physics", 3, 3, 7], ["CSIR11", "Introduction to Programming", 3, 3, 3], ["HSIR11", "English for Communication", 4, 4, 8]],
  "CSE-BTECH-2": [["MAIR21", "Complex Analysis and Differential Equations", 4, 4, 6], ["CSPC21", "Digital Systems Design", 4, 4, 4], ["CSPC22", "Data Structures", 4, 4, 2], ["CSLR21", "Data Structures Laboratory", 2, 3, 5]],
  "CSE-BTECH-3": [["CSPC31", "Principles of Programming Languages", 4, 4, 8], ["CSPC32", "Computer Organisation", 4, 4, 4], ["CSPC33", "Discrete Structures", 4, 4, 6], ["MAIR32", "Probability and Statistics", 4, 4, 7], ["CSLR31", "Digital Laboratory", 2, 3, 5]],
  "CSE-BTECH-4": [["CSPC41", "Formal Languages and Automata Theory", 4, 4, 6], ["CSPC42", "Design and Analysis of Algorithms", 4, 4, 2], ["CSPC43", "Operating Systems", 4, 4, 1], ["CSLR41", "Operating Systems Laboratory", 2, 3, 3], ["CSLR42", "Algorithms Laboratory", 2, 3, 5]],
  "CSE-BTECH-5": [["CSPC51", "Computer Networks", 4, 4, 2], ["CSPC52", "Database Management Systems", 4, 4, 1], ["CSPC53", "Compiler Design", 4, 4, 3], ["CSPE51", "Machine Learning", 3, 3, 4], ["CSLR51", "Networks Laboratory", 2, 3, 2], ["CSLR52", "Database Laboratory", 2, 3, 5]],
  "CSE-BTECH-6": [["CSPC61", "Software Engineering", 4, 4, 8], ["CSPC62", "Computer Graphics", 4, 4, 7], ["CSPE61", "Cloud Computing", 3, 3, 3], ["CSLR61", "Software Engineering Laboratory", 2, 3, 5]],
  "CSE-BTECH-7": [["CSPC71", "Information Security", 4, 4, 1], ["CSPE71", "Distributed Systems", 3, 3, 3], ["CSPE72", "Natural Language Processing", 3, 3, 4], ["CSLR71", "Security Laboratory", 2, 3, 5]],
  "CSE-MTECH-1": [["CS601", "Advanced Data Structures", 4, 4, 2], ["CS603", "Mathematical Foundations of Computing", 4, 4, 6], ["CS605", "Advanced Computer Architecture", 4, 4, 4], ["CS609", "Advanced Programming Laboratory", 2, 3, 5]],
  "CSE-MTECH-2": [["CS602", "Advanced Algorithms", 4, 4, 2], ["CS604", "Advanced Operating Systems", 4, 4, 1], ["CS612", "Deep Learning", 3, 3, 4], ["CS610", "Research Methods Laboratory", 2, 3, 5]],
  "CSE-MTECH-3": [["CS691", "Research Seminar", 2, 2, 6]],
  "ECE-BTECH-4": [["ECPC41", "Signals and Systems", 4, 4, 2], ["ECPC42", "Analog Circuits", 4, 4, 1], ["ECPC43", "Transmission Lines", 4, 4, 3]],
  "ECE-BTECH-5": [["ECPC51", "Digital Signal Processing", 4, 4, 2], ["ECPC52", "Communication Theory", 4, 4, 1], ["ECPC53", "Microprocessors and Microcontrollers", 4, 4, 3], ["ECLR51", "Signal Processing Laboratory", 2, 3, 4]],
  "EEE-BTECH-5": [["EEPC51", "Power Systems", 4, 4, 1], ["EEPC52", "Control Systems", 4, 4, 2], ["EEPC53", "Power Electronics", 4, 4, 3]],
  "MECH-BTECH-5": [["MEPC51", "Heat and Mass Transfer", 4, 4, 1], ["MEPC52", "Machine Design", 4, 4, 2], ["MEPC53", "Dynamics of Machinery", 4, 4, 3]],
  "CIVIL-BTECH-5": [["CEPC51", "Structural Analysis", 4, 4, 1], ["CEPC52", "Geotechnical Engineering", 4, 4, 2], ["CEPC53", "Environmental Engineering", 4, 4, 3]],
  "CHEM-BTECH-5": [["CLPC51", "Mass Transfer", 4, 4, 1], ["CLPC52", "Chemical Reaction Engineering", 4, 4, 2], ["CLPC53", "Process Heat Transfer", 4, 4, 3]],
  "ICE-BTECH-5": [["ICPC51", "Industrial Instrumentation", 4, 4, 1], ["ICPC52", "Process Control", 4, 4, 2], ["ICPC53", "Sensors and Transducers", 4, 4, 3]],
  "PROD-BTECH-5": [["PRPC51", "Metal Cutting and Tooling", 4, 4, 1], ["PRPC52", "Operations Research", 4, 4, 2], ["PRPC53", "Metrology and Quality", 4, 4, 3]],
  "MME-BTECH-5": [["MTPC51", "Phase Transformations", 4, 4, 1], ["MTPC52", "Mechanical Behaviour of Materials", 4, 4, 2], ["MTPC53", "Iron and Steel Making", 4, 4, 3]],
  "ARCH-BTECH-5": [["ARPC51", "Architectural Design", 6, 4, 1], ["ARPC52", "Building Services", 3, 3, 2], ["ARPC53", "History of Architecture", 3, 3, 3]],
};

/** department, programme, joining year, section, students on roll */
export const BATCHES: { dept: DeptId; programme: Programme; year: number; section: string; from: number; count: number; lateral: number[] }[] = [
  { dept: "CSE", programme: "BTECH", year: 2025, section: "A", from: 1, count: 44, lateral: [] },
  { dept: "CSE", programme: "BTECH", year: 2024, section: "A", from: 1, count: 40, lateral: [301, 302] },
  { dept: "CSE", programme: "BTECH", year: 2024, section: "B", from: 41, count: 38, lateral: [303, 304] },
  { dept: "CSE", programme: "BTECH", year: 2023, section: "A", from: 1, count: 42, lateral: [] },
  { dept: "CSE", programme: "MTECH", year: 2026, section: "A", from: 1, count: 24, lateral: [] },
  { dept: "CSE", programme: "MTECH", year: 2025, section: "A", from: 1, count: 22, lateral: [] },
  ...DEPARTMENTS.filter((d) => d.id !== "CSE").map((d) => ({ dept: d.id, programme: "BTECH" as const, year: 2024, section: "A", from: 1, count: d.id === "ARCH" ? 28 : 36, lateral: [] as number[] })),
];

const CSE_FACULTY = ["S. Venkatesh", "Meena Raghavan", "Arun Prakash", "Kavitha Subramanian", "Imran Sheikh", "Leela Thomas", "Rajat Banerjee", "Nandini Iyer"];
export const FACULTY_NAMES: Record<DeptId, string[]> = {
  CSE: CSE_FACULTY,
  ECE: ["Harini Chandrasekar", "Joseph Mathew", "Pooja Deshmukh", "Vikram Reddy"],
  EEE: ["Anand Kulkarni", "Shalini Menon", "Prakash Jha"],
  MECH: ["Murali Krishnan", "Farhan Qureshi", "Deepa Nair"],
  CIVIL: ["Ramesh Babu", "Sunita Mishra", "Gokul Anand"],
  CHEM: ["Usha Rani", "Tapan Ghosh", "Sandeep Kaur"],
  ICE: ["Balaji Natarajan", "Reena Kapoor", "Manoj Pillai"],
  PROD: ["Senthil Kumar", "Asha Bhatt", "Naveen Rao"],
  MME: ["Vasudha Hegde", "Dinesh Patil", "Mary George"],
  ARCH: ["Zoya Khan", "Kiran Joshi", "Aravind Selvam"],
};

export const FIRST_NAMES = ["Aarav", "Ishita", "Vihaan", "Divya", "Karthik", "Sneha", "Rohan", "Priya", "Aditya", "Nithya", "Siddharth", "Meera", "Arjun", "Lakshmi", "Pranav", "Fatima", "Harish", "Tanvi", "Nikhil", "Swathi", "Yash", "Keerthana", "Abhishek", "Riya", "Surya", "Aishwarya", "Manish", "Deepika", "Varun", "Anjali", "Gautham", "Pavithra", "Samuel", "Shreya", "Ashwin", "Kavya", "Zaid", "Bhavana", "Mohit", "Janani", "Rakesh", "Sahana", "Tejas"];
export const LAST_NAMES = ["Kumar", "Sharma", "Iyer", "Reddy", "Nair", "Patel", "Singh", "Das", "Menon", "Gupta", "Rajan", "Joseph", "Naidu", "Chatterjee", "Pillai", "Khan", "Shetty", "Mishra", "Balan", "Verma", "Srinivasan", "Yadav", "Bose", "Murugan", "Jain", "Rao", "Selvaraj", "Pandey", "Krishnan"];

/** People behind the demo logins. Every name in this folder is fictional. */
export const NAMED_STUDENTS: Record<string, string> = {
  "106124007": "Ananya Krishnan",
  "106124012": "Rahul Verma",
  "106123015": "Karthik Subramanian",
  "206125004": "Sneha Kulkarni",
  "406124002": "Arvind Ramanathan",
};

export const HOLIDAYS: { date: string; name: string }[] = [
  { date: "2026-08-15", name: "Independence Day" },
  { date: "2026-09-14", name: "Vinayaka Chaturthi" },
  { date: "2026-10-02", name: "Gandhi Jayanti" },
  { date: "2026-10-19", name: "Ayudha Pooja" },
  { date: "2026-10-20", name: "Vijayadasami" },
  { date: "2026-12-25", name: "Christmas" },
];
