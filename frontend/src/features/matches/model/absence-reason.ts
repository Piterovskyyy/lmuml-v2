const reasonLabels = new Map([
  ["ankle injury", "Uraz kostki"],
  ["ankle/foot injury", "Uraz kostki lub stopy"],
  ["back injury", "Uraz pleców"],
  ["bowel disease", "Choroba jelit"],
  ["broken nose", "Złamany nos"],
  ["calf injury", "Uraz łydki"],
  ["concussion", "Wstrząśnienie mózgu"],
  ["groin injury", "Uraz pachwiny"],
  ["hamstring", "Uraz tylnej części uda"],
  ["illness", "Choroba"],
  ["knee injury", "Uraz kolana"],
  ["knock", "Stłuczenie"],
  ["medical condition", "Powody zdrowotne"],
  ["muscle injury", "Uraz mięśniowy"],
  ["neck injury", "Uraz szyi"],
  ["shoulder injury", "Uraz barku"],
  ["suspension", "Zawieszenie"],
  ["thigh injury", "Uraz uda"],
  ["thigh problems", "Problemy z udem"],
  ["tonsillitis", "Zapalenie migdałków"],
  ["unknown", "Przyczyna niepodana"],
  ["virus", "Infekcja wirusowa"],
]);

export function absenceReason(reason: string) {
  return reasonLabels.get(reason.toLowerCase()) ?? reason;
}
