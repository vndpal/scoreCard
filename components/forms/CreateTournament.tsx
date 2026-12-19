import { router } from "expo-router";
import {
  ensureOfflineReady,
  warmOfflineCache,
} from "@/utils/warmOfflineCache";
import React, { useEffect, useState } from "react";
import {
  Keyboard,
  View,
  StyleSheet,
  GestureResponderEvent,
  Text,
  StyleProp,
  ViewStyle,
  Alert,
} from "react-native";
import {
  Button,
  TextInput,
  HelperText,
  Switch,
  Card,
  IconButton,
} from "react-native-paper";
import { useFormik } from "formik";
import * as Yup from "yup";
import { useAppContext } from "@/context/AppContext";
import { Tournament } from "@/firebase/models/Tournament";
import { Timestamp } from "@react-native-firebase/firestore";
import { Match } from "@/firebase/models/Match";

const MIN_TEAMS = 2;

const createTournamentSchema = Yup.object().shape({
  name: Yup.string().required("Tournament name is required"),
  isBoxCricket: Yup.boolean().required("Box Cricket is required"),
  numberOfTeams: Yup.number()
    .min(MIN_TEAMS, `At least ${MIN_TEAMS} teams`)
    .required("Number of teams is required"),
});

export const CreateTournament = ({
  style,
}: {
  style: StyleProp<ViewStyle>;
}) => {
  const { currentTheme, club, updateCurrentTournament } = useAppContext();
  const themeStyles = currentTheme === "dark" ? darkStyles : lightStyles;

  // Start refreshing the offline cache as soon as the form opens: the user
  // spends several seconds filling it in, so by the time they submit this has
  // usually finished and the gate below costs them nothing.
  useEffect(() => {
    if (club?.id) {
      void warmOfflineCache(club.id);
    }
  }, [club?.id]);

  const handleSubmit = async () => {
    const { name, isBoxCricket, numberOfTeams } = formik.values;

    // A tournament is created on match day, so this is the earliest and best
    // chance to get this device ready for a day with no signal.
    if (!(await ensureOfflineReady(club?.id ?? ""))) {
      return;
    }

    const latestTournament = await Tournament.getByStatus(
      "ongoing",
      club?.id ?? ""
    );

    if (latestTournament.length > 0) {
      const ongoingMatches = await Match.getLiveMatchesByTournament(
        latestTournament[0].id
      );

      if (ongoingMatches.length > 0) {
        Alert.alert(
          "Ongoing match in progress",
          "Please complete all ongoing matches in the current tournament before creating a new one."
        );
        return;
      }

      await Tournament.update(latestTournament[0].id, {
        status: "completed",
      });
    }

    const newTournament = await Tournament.create({
      name,
      date: Timestamp.now(),
      clubId: club?.id ?? "",
      status: "ongoing",
      isBoxCricket,
      numberOfTeams,
    });

    updateCurrentTournament(newTournament.id);

    Keyboard.dismiss();
    router.replace("/teamLineup");
  };

  const formik = useFormik({
    initialValues: {
      name: new Date().toLocaleDateString("en-GB").replace(/\//g, "-"),
      isBoxCricket: false,
      numberOfTeams: MIN_TEAMS,
    },
    validationSchema: createTournamentSchema,
    onSubmit: async (values) => {
      await handleSubmit();
    },
  });

  return (
    <Card style={[styles.card, themeStyles.card, style]}>
      <Card.Content>
        <TextInput
          style={[styles.input, themeStyles.input]}
          mode="outlined"
          label="Tournament Name"
          placeholderTextColor={"#aaa"}
          value={formik.values.name}
          onChangeText={formik.handleChange("name")}
          onBlur={formik.handleBlur("name")}
          error={!!formik.errors.name && !!formik.touched.name}
        />

        <View style={[styles.switchContainer, themeStyles.switchContainer]}>
          <Text style={[styles.label, themeStyles.label]}>
            Box Cricket Rules
          </Text>
          <Switch
            value={formik.values.isBoxCricket}
            style={[styles.switch]}
            onValueChange={(value) =>
              void formik.setFieldValue("isBoxCricket", value)
            }
          />
        </View>

        <View style={[styles.switchContainer, themeStyles.switchContainer]}>
          <Text style={[styles.label, themeStyles.label]}>Number of Teams</Text>
          <View style={styles.stepperContainer}>
            <IconButton
              icon="minus"
              mode="contained"
              size={18}
              disabled={formik.values.numberOfTeams <= MIN_TEAMS}
              onPress={() =>
                void formik.setFieldValue(
                  "numberOfTeams",
                  Math.max(MIN_TEAMS, formik.values.numberOfTeams - 1)
                )
              }
            />
            <Text style={[styles.stepperValue, themeStyles.label]}>
              {formik.values.numberOfTeams}
            </Text>
            <IconButton
              icon="plus"
              mode="contained"
              size={18}
              onPress={() =>
                void formik.setFieldValue(
                  "numberOfTeams",
                  formik.values.numberOfTeams + 1
                )
              }
            />
          </View>
        </View>

        <HelperText
          type="error"
          padding="none"
          visible={!!formik.errors.name && !!formik.touched.name}
        >
          {formik.errors.name}
        </HelperText>

        <Button
          textColor="white"
          buttonColor="#0c66e4"
          mode="contained"
          onPress={formik.handleSubmit as (e?: GestureResponderEvent) => void}
        >
          Create New Tournament
        </Button>
      </Card.Content>
    </Card>
  );
};

const styles = StyleSheet.create({
  card: {
    margin: 16,
    elevation: 4,
    borderRadius: 8,
  },
  formContainer: {
    flex: 1,
    justifyContent: "flex-start",
    padding: 10,
    backgroundColor: "transparent",
  },
  input: {},
  label: {
    fontSize: 16,
    fontWeight: "500",
    marginHorizontal: 8,
  },
  switchContainer: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "flex-start",
    marginVertical: 16,
    paddingHorizontal: 4,
    height: 48,
  },
  switch: {
    minWidth: 60,
    minHeight: 30,
    transform: [{ scaleX: 1.4 }, { scaleY: 1.1 }],
  },
  stepperContainer: {
    flexDirection: "row",
    alignItems: "center",
  },
  stepperValue: {
    fontSize: 18,
    fontWeight: "600",
    minWidth: 32,
    textAlign: "center",
  },
});

const lightStyles = StyleSheet.create({
  input: {
    backgroundColor: "#fff",
  },
  label: {
    color: "#333",
  },
  card: {
    backgroundColor: "#fff",
  },
  switchContainer: {
    backgroundColor: "#f5f5f5",
    borderRadius: 4,
  },
});

const darkStyles = StyleSheet.create({
  input: {
    backgroundColor: "#1e1e1e",
  },
  label: {
    color: "#fff",
  },
  card: {
    backgroundColor: "#2d2d2d",
  },
  switchContainer: {
    backgroundColor: "#1e1e1e",
    borderRadius: 4,
  },
});
