import React from "react";
import { Compass, Plus, Trash2 } from "lucide-react";
import type { SkillsTabModel } from "./useSkillsTab";
import { useGuideActions } from "./useGuideActions";
import { groupSkills } from "../service/skillGroups";
import styles from "./SkillsTab.module.css";

export function SkillsList({ model }: { model: SkillsTabModel }): React.ReactElement {
  const { skills, selectedSkillId, setSelectedSkillId, handleNewSkill, handleDelete } = model;
  const guides = useGuideActions();

  return (
    <div className={styles.listColumn}>
      <div className={styles.listHeader}>
        <h3 className={styles.listTitle}>Skills</h3>
        <span>
          <button type="button" onClick={() => void guides.newGuide()} className={styles.newButton} title="Start an approach guide: how a model should go about a kind of problem">
            <Compass size={14} />
            <span>New guide</span>
          </button>
          <button type="button" onClick={handleNewSkill} className={styles.newButton}>
            <Plus size={14} />
            <span>New skill</span>
          </button>
        </span>
      </div>

      {groupSkills(skills).map((group) => (
        <section key={group.id} className={styles.group} aria-labelledby={`skill-group-${group.id}`}>
          <div className={styles.groupHeader}>
            <h4 id={`skill-group-${group.id}`} className={styles.groupTitle}>{group.label}</h4>
            <p className={styles.groupDescription}>{group.description}</p>
          </div>
          <ul className={styles.list} aria-label={group.label}>
            {group.skills.map((skill) => {
              const isSelected = skill.id === selectedSkillId;
              return (
                <li key={skill.id}>
                  <div
                    role="button"
                    tabIndex={0}
                    aria-current={isSelected ? "true" : undefined}
                    onClick={() => setSelectedSkillId(skill.id)}
                    onKeyDown={(event) => {
                      if (event.target !== event.currentTarget) return;
                      if (event.key === "Enter" || event.key === " ") {
                        event.preventDefault();
                        setSelectedSkillId(skill.id);
                      }
                    }}
                    className={`${styles.item} ${isSelected ? styles.itemActive : ""}`}
                  >
                    <span className={styles.itemText}>
                      <span className={styles.itemNameRow}>
                        <span className={styles.itemName}>{skill.name}</span>
                      </span>
                      <span className={styles.itemDesc}>{skill.description || "No description"}</span>
                    </span>
                    {skill.systemPrompt.trim() && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          void guides.convert(skill);
                        }}
                        className={styles.deleteButton}
                        title={`Convert ${skill.name} to an approach guide (the skill is kept)`}
                        aria-label={`Convert ${skill.name} to guide`}
                      >
                        <Compass size={13} />
                      </button>
                    )}
                    {!skill.isBuiltIn && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleDelete(skill.id);
                        }}
                        className={styles.deleteButton}
                        title={`Delete ${skill.name}`}
                        aria-label={`Delete ${skill.name}`}
                      >
                        <Trash2 size={13} />
                      </button>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        </section>
      ))}
    </div>
  );
}
