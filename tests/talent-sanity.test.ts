import { describe, expect, it } from "vitest";
import { emailProblem, linkedinProblem, linkProblem, longTextProblem, nameProblem, phoneProblem, shortTextProblem } from "@/lib/utils/talent-sanity";

describe("plainly fake answers on the application form", () => {
  it("flags junk names but not real ones", () => {
    for (const name of ["test", "asdf", "aaaa", "abc", "qwerty", "123", "Ada Lovelace", "xyz"]) expect(nameProblem(name), name).toBeTruthy();
    for (const name of ["Om", "R Kiran Rao", "Suryanarayan Mohapatra", "Anna", "Meera Shah", "José Álvarez", "अदिति"]) expect(nameProblem(name), name).toBeNull();
  });

  it("flags fake emails and phones", () => {
    for (const email of ["test@test.com", "abc@abc.com", "you@domain.com", "asdf@gmail.com", "aaaa@gmail.com", "x@example.com"]) expect(emailProblem(email), email).toBeTruthy();
    for (const email of ["meera.shah94@gmail.com", "dev.k@outlook.com", "ab@buildablelabs.com", "work@meerashah.dev"]) expect(emailProblem(email), email).toBeNull();
    for (const phone of ["9999999999", "+91 1234567890", "0000000000", "9876543210", "1212121212"]) expect(phoneProblem(phone), phone).toBeTruthy();
    for (const phone of ["+91 91234 56781", "+917012345698", "09000033333"]) expect(phoneProblem(phone), phone).toBeNull();
  });

  it("flags junk city, role and links", () => {
    expect(shortTextProblem("asdf", "city")).toBeTruthy();
    expect(shortTextProblem("Bengaluru", "city")).toBeNull();
    expect(shortTextProblem("123", "city")).toBeTruthy();
    expect(shortTextProblem("Pune", "city")).toBeNull();
    expect(shortTextProblem("Backend + AI engineer", "role")).toBeNull();
    for (const link of ["github.com/you", "example.com", "yourproduct.com", "abc", "test.com/me"]) expect(linkProblem(link), link).toBeTruthy();
    for (const link of ["https://github.com/meera-builds", "meerashah.world", "https://devk.lol"]) expect(linkProblem(link), link).toBeNull();
    for (const url of ["linkedin.com/in/you", "linkedin.com/in/test", "linkedin.com/in/ab"]) expect(linkedinProblem(url), url).toBeTruthy();
    expect(linkedinProblem("https://www.linkedin.com/in/meera-shah-dev")).toBeNull();
  });

  it("flags nonsense long answers but keeps short honest ones", () => {
    for (const text of ["asdfasdfasdf", "aaaaaaaaaaaa", "test test test", "sdfghjkl wrtyplk", "qwertyuiop"]) expect(longTextProblem(text, "x"), text).toBeTruthy();
    for (const text of ["Because i need a well paying job", "Built a 1234567890-scale queue in Rust.", "Real AI work, small team.", "https://github.com/meera-builds/rate-limiter"]) expect(longTextProblem(text, "x"), text).toBeNull();
  });
});
